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
        JSON.stringify({ error: 'No autorizado: falta token de sesión.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 1. Verify caller is an authenticated ADMIN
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

    if (callerRole !== 'admin') {
      return new Response(
        JSON.stringify({ error: 'Acceso denegado: solo el usuario Administrador puede gestionar cuentas del panel consultor.' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const body = await req.json();
    const { action } = body;

    // ACTION 1: LIST ALL ADMIN & CONSULTANT USERS
    if (action === 'list') {
      const [{ data: authList, error: listErr }, { data: profiles }] = await Promise.all([
        adminClient.auth.admin.listUsers({ perPage: 200 }),
        adminClient.from('profiles').select('id, role, first_name, last_name, organization_id'),
      ]);

      if (listErr) throw listErr;

      const profileMap = new Map((profiles || []).map((p: any) => [p.id, p]));
      const teamUsers = (authList?.users || [])
        .filter((u: any) => {
          const prof = profileMap.get(u.id);
          // Only include users belonging to Estudio GS (explicit profile row or gs_role metadata)
          return Boolean(prof || u.user_metadata?.gs_role);
        })
        .map((u: any) => {
          const prof = profileMap.get(u.id);
          const role =
            prof?.role ||
            u.user_metadata?.gs_role ||
            (u.email?.toLowerCase().includes('cliente@') ? 'client' : 'consultant');
          const fullName =
            prof?.full_name ||
            [prof?.first_name, prof?.last_name].filter(Boolean).join(' ') ||
            u.user_metadata?.full_name ||
            u.email;
          return {
            id: u.id,
            email: u.email,
            full_name: fullName,
            role,
            created_at: u.created_at,
            last_sign_in_at: u.last_sign_in_at,
            is_self: u.id === callerUser.id,
          };
        })
        .filter((u: any) => u.role === 'admin' || u.role === 'consultant')
        .sort((a: any, b: any) => (a.role === 'admin' ? -1 : 1) - (b.role === 'admin' ? -1 : 1));

      return new Response(
        JSON.stringify({ success: true, users: teamUsers }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // ACTION 2: CREATE NEW CONSULTANT OR ADMIN USER
    if (action === 'create') {
      const cleanEmail = String(body.email || '').trim().toLowerCase();
      const cleanPassword = String(body.password || '');
      const cleanName = String(body.full_name || '').trim();
      const targetRole = body.role === 'admin' ? 'admin' : 'consultant';

      if (!cleanName || cleanName.length < 2) {
        return new Response(
          JSON.stringify({ error: 'Ingrese el nombre completo del consultor.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      if (!cleanEmail || !cleanEmail.includes('@')) {
        return new Response(
          JSON.stringify({ error: 'Ingrese un correo electrónico válido.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      if (cleanPassword.length < 6) {
        return new Response(
          JSON.stringify({ error: 'La contraseña debe tener al menos 6 caracteres.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const { data: createdData, error: createErr } = await adminClient.auth.admin.createUser({
        email: cleanEmail,
        password: cleanPassword,
        email_confirm: true,
        user_metadata: {
          gs_role: targetRole,
          full_name: cleanName,
        },
      });

      if (createErr || !createdData?.user) {
        const msg = createErr?.message || 'No se pudo crear el usuario.';
        const friendly = msg.toLowerCase().includes('already')
          ? `El correo "${cleanEmail}" ya está registrado en el sistema.`
          : msg;
        return new Response(
          JSON.stringify({ error: friendly }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const newUserId = createdData.user.id;
      const parts = cleanName.split(/\s+/);
      const firstName = parts[0] || cleanName;
      const lastName = parts.slice(1).join(' ') || 'GS';

      const { error: profileErr } = await adminClient.from('profiles').upsert(
        {
          id: newUserId,
          organization_id: null,
          role: targetRole,
          email: cleanEmail,
          full_name: cleanName,
          first_name: firstName,
          last_name: lastName,
        },
        { onConflict: 'id' }
      );

      if (profileErr) {
        await adminClient.auth.admin.deleteUser(newUserId).catch(() => {});
        return new Response(
          JSON.stringify({ error: `Error creando perfil de consultor: ${profileErr.message}` }),
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          user: {
            id: newUserId,
            email: cleanEmail,
            full_name: cleanName,
            role: targetRole,
          },
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // ACTION 3: UPDATE ROLE OR RESET PASSWORD
    if (action === 'update') {
      const targetUserId = String(body.user_id || '');
      if (!targetUserId) {
        return new Response(
          JSON.stringify({ error: 'Falta user_id.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const updatePayload: any = {};
      if (body.password && String(body.password).length >= 6) {
        updatePayload.password = String(body.password);
      }
      if (body.role === 'admin' || body.role === 'consultant') {
        if (targetUserId === callerUser.id && body.role !== 'admin') {
          return new Response(
            JSON.stringify({ error: 'No podés quitarte tu propio rol de Administrador.' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
        updatePayload.user_metadata = { gs_role: body.role };
        await adminClient.from('profiles').update({ role: body.role }).eq('id', targetUserId);
      }

      if (Object.keys(updatePayload).length > 0) {
        const { error: updErr } = await adminClient.auth.admin.updateUserById(targetUserId, updatePayload);
        if (updErr) throw updErr;
      }

      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // ACTION 4: DELETE CONSULTANT USER
    if (action === 'delete') {
      const targetUserId = String(body.user_id || '');
      if (!targetUserId) {
        return new Response(
          JSON.stringify({ error: 'Falta user_id.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      if (targetUserId === callerUser.id) {
        return new Response(
          JSON.stringify({ error: 'No podés eliminar tu propia cuenta de Administrador.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      await adminClient.from('profiles').delete().eq('id', targetUserId);
      const { error: delErr } = await adminClient.auth.admin.deleteUser(targetUserId);
      if (delErr) throw delErr;

      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ error: 'Acción no reconocida.' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    console.error('[manage-consultant-users] Fatal error:', err);
    return new Response(
      JSON.stringify({ error: err?.message || 'Error interno gestionando usuarios.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
