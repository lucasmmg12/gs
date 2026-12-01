import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';

    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error('Configuración de servidor Supabase incompleta.');
    }

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'No autorizado: falta token de sesión del consultor.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 1. Verify caller is an authenticated consultant/admin (never a 'client')
    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: { user: callerUser }, error: callerErr } = await callerClient.auth.getUser();
    if (callerErr || !callerUser) {
      return new Response(
        JSON.stringify({ error: 'Sesión inválida o expirada. Inicie sesión nuevamente.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: callerProfile } = await adminClient
      .from('profiles')
      .select('role')
      .eq('id', callerUser.id)
      .maybeSingle();

    const callerRole =
      callerProfile?.role ||
      callerUser.user_metadata?.gs_role ||
      callerUser.user_metadata?.role ||
      'admin';

    if (callerRole === 'client') {
      return new Response(
        JSON.stringify({ error: 'Permisos insuficientes: solo consultores GS pueden crear usuarios clientes.' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 2. Parse and validate payload
    const { organization_id, organization_name, email, password, full_name } = await req.json();

    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');
    const cleanName = String(full_name || `Directorio ${organization_name || 'Cliente'}`).trim();

    if (!organization_id) {
      return new Response(
        JSON.stringify({ error: 'Falta organization_id para vincular el usuario.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return new Response(
        JSON.stringify({ error: 'Ingrese un correo electrónico válido para el usuario cliente.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    if (cleanPassword.length < 6) {
      return new Response(
        JSON.stringify({ error: 'La contraseña debe tener al menos 6 caracteres.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 3. Create Supabase Auth user with email_confirm: true (omit metadata.role to avoid shared auth trigger conflict)
    const { data: createdData, error: createErr } = await adminClient.auth.admin.createUser({
      email: cleanEmail,
      password: cleanPassword,
      email_confirm: true,
      user_metadata: {
        gs_role: 'client',
        organization_id,
        organization_name: organization_name || '',
        full_name: cleanName,
      },
    });

    if (createErr || !createdData?.user) {
      const msg = createErr?.message || 'No se pudo crear el usuario en Auth.';
      const friendlyMsg = msg.toLowerCase().includes('already')
        ? `El correo "${cleanEmail}" ya se encuentra registrado en el sistema.`
        : msg;
      return new Response(
        JSON.stringify({ error: friendlyMsg }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const newUserId = createdData.user.id;
    const nameParts = cleanName.split(/\s+/);
    const firstName = nameParts[0] || 'Directorio';
    const lastName = nameParts.slice(1).join(' ') || (organization_name || '');

    // 4. Upsert strictly isolated client profile for PostgreSQL RLS
    const { error: profileErr } = await adminClient.from('profiles').upsert(
      {
        id: newUserId,
        organization_id,
        role: 'client',
        email: cleanEmail,
        full_name: cleanName,
        first_name: firstName,
        last_name: lastName,
      },
      { onConflict: 'id' }
    );

    if (profileErr) {
      console.error('[create-client-user] Profile upsert error:', profileErr.message);
      // Rollback auth user if profile fails so we don't leave orphaned accounts
      await adminClient.auth.admin.deleteUser(newUserId).catch(() => {});
      return new Response(
        JSON.stringify({ error: `Error vinculando perfil de cliente: ${profileErr.message}` }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        user_id: newUserId,
        email: cleanEmail,
        organization_id,
        role: 'client',
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    console.error('[create-client-user] Fatal error:', err);
    return new Response(
      JSON.stringify({ error: err?.message || 'Error interno creando usuario cliente.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
