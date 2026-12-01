import { useEffect, useState } from 'react';
import {
  UserPlus,
  Users,
  ShieldCheck,
  KeyRound,
  Copy,
  Check,
  Trash2,
  RefreshCw,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
} from 'lucide-react';
import { supabase } from '../lib/supabase';

interface TeamUser {
  id: string;
  email: string;
  full_name: string;
  role: 'admin' | 'consultant';
  created_at: string;
  last_sign_in_at: string | null;
  is_self: boolean;
}

function generateSecurePassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$';
  let out = 'GS-';
  for (let i = 0; i < 10; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export default function ConsultantUsers() {
  const [users, setUsers] = useState<TeamUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Create form state
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState(generateSecurePassword());
  const [showPassword, setShowPassword] = useState(true);
  const [role, setRole] = useState<'consultant' | 'admin'>('consultant');
  const [creating, setCreating] = useState(false);

  // Last created credentials banner for easy copy
  const [lastCreated, setLastCreated] = useState<{ email: string; password: string; fullName: string; role: string } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Row action busy state
  const [busyId, setBusyId] = useState<string | null>(null);

  const invokeManage = async (payload: Record<string, any>) => {
    const { data, error: fnErr } = await supabase.functions.invoke('manage-consultant-users', {
      body: payload,
    });
    if (fnErr) {
      throw new Error(fnErr.message || 'Error conectando con manage-consultant-users');
    }
    if (data?.error) {
      throw new Error(data.error);
    }
    return data;
  };

  const fetchUsers = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await invokeManage({ action: 'list' });
      setUsers(data?.users || []);
    } catch (err: any) {
      setError(err?.message || 'No se pudo cargar la lista de usuarios del equipo.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await invokeManage({
        action: 'create',
        full_name: fullName.trim(),
        email: email.trim().toLowerCase(),
        password,
        role,
      });
      setLastCreated({
        email: email.trim().toLowerCase(),
        password,
        fullName: fullName.trim(),
        role: role === 'admin' ? 'Administrador' : 'Consultor GS',
      });
      setSuccessMsg(`Usuario "${fullName.trim()}" creado y habilitado para ingresar al Back-Office GS.`);
      setFullName('');
      setEmail('');
      setPassword(generateSecurePassword());
      setRole('consultant');
      await fetchUsers();
    } catch (err: any) {
      setError(err?.message || 'Error al crear el usuario.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleRole = async (u: TeamUser) => {
    const nextRole = u.role === 'admin' ? 'consultant' : 'admin';
    setBusyId(u.id);
    setError(null);
    try {
      await invokeManage({ action: 'update', user_id: u.id, role: nextRole });
      setSuccessMsg(`Rol de ${u.full_name} actualizado a ${nextRole === 'admin' ? 'Administrador' : 'Consultor GS'}.`);
      await fetchUsers();
    } catch (err: any) {
      setError(err?.message || 'Error actualizando rol.');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetPassword = async (u: TeamUser) => {
    const newPass = generateSecurePassword();
    setBusyId(u.id);
    setError(null);
    try {
      await invokeManage({ action: 'update', user_id: u.id, password: newPass });
      setLastCreated({
        email: u.email,
        password: newPass,
        fullName: u.full_name,
        role: u.role === 'admin' ? 'Administrador' : 'Consultor GS',
      });
      setSuccessMsg(`Contraseña restablecida para ${u.email}. Copiá las nuevas credenciales arriba.`);
    } catch (err: any) {
      setError(err?.message || 'Error restableciendo contraseña.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (u: TeamUser) => {
    if (!window.confirm(`¿Eliminar definitivamente el acceso al Back-Office de ${u.full_name} (${u.email})?`)) return;
    setBusyId(u.id);
    setError(null);
    try {
      await invokeManage({ action: 'delete', user_id: u.id });
      setSuccessMsg(`Usuario ${u.email} eliminado correctamente.`);
      await fetchUsers();
    } catch (err: any) {
      setError(err?.message || 'Error eliminando usuario.');
    } finally {
      setBusyId(null);
    }
  };

  const copyCredentials = () => {
    if (!lastCreated) return;
    const text = `Acceso Back-Office Estudio GS\nNombre: ${lastCreated.fullName}\nRol: ${lastCreated.role}\nCorreo: ${lastCreated.email}\nContraseña: ${lastCreated.password}`;
    navigator.clipboard.writeText(text);
    setCopiedCreds(true);
    setTimeout(() => setCopiedCreds(false), 2500);
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0D9488] mb-1">
            <ShieldCheck className="w-4 h-4" /> Administración de Accesos · Solo Admin
          </div>
          <h1 className="font-display text-2xl font-bold text-[#17324D] tracking-tight">
            Equipo Consultor y Usuarios del Panel
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Creá y administrá cuentas de Consultores GS y Administradores para operar el Back-Office completo de la consultora.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchUsers}
          disabled={loading}
          className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 self-start cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Actualizar lista
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {successMsg && (
        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {successMsg}
        </div>
      )}

      {lastCreated && (
        <div className="p-4 rounded-lg bg-[#EDF3F8] border border-[#17324D]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="space-y-1">
            <div className="font-bold text-[#17324D]">
              Credenciales listas para compartir — {lastCreated.fullName} ({lastCreated.role})
            </div>
            <div className="font-mono text-slate-700">
              Correo: <strong>{lastCreated.email}</strong> · Contraseña: <strong>{lastCreated.password}</strong>
            </div>
          </div>
          <button
            type="button"
            onClick={copyCredentials}
            className="px-3.5 py-2 rounded-lg bg-[#17324D] hover:bg-[#0F2438] text-white font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            {copiedCreds ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedCreds ? 'Copiado' : 'Copiar credenciales'}
          </button>
        </div>
      )}

      {/* Alta de Nuevo Usuario Consultor */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-xs p-5 space-y-4">
        <h2 className="font-display text-sm font-bold text-[#17324D] flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-[#0D9488]" />
          Alta de Nuevo Usuario para el Panel Consultor
        </h2>
        <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end text-xs">
          <div className="md:col-span-3">
            <label className="block font-semibold text-slate-700 mb-1">Nombre completo *</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Ej: Leandro Díaz"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#0D9488] focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block font-semibold text-slate-700 mb-1">Correo electrónico *</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="leandro@estudiogs.com"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#0D9488] focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block font-semibold text-slate-700 mb-1 flex items-center justify-between">
              <span>Contraseña inicial *</span>
              <button
                type="button"
                onClick={() => setPassword(generateSecurePassword())}
                className="text-[10px] text-[#0D9488] hover:underline font-semibold cursor-pointer"
              >
                Generar
              </button>
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-8 text-xs font-mono focus:border-[#0D9488] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((p) => !p)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
          <div className="md:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">Rol de acceso</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as 'consultant' | 'admin')}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 focus:border-[#0D9488] focus:outline-none"
            >
              <option value="consultant">Consultor GS</option>
              <option value="admin">Administrador</option>
            </select>
          </div>
          <div className="md:col-span-1">
            <button
              type="submit"
              disabled={creating}
              className="w-full py-2 px-3 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white font-semibold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
            >
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Crear'}
            </button>
          </div>
        </form>
      </div>

      {/* Tabla de Usuarios del Equipo */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <h2 className="font-display text-sm font-bold text-[#17324D] flex items-center gap-2">
            <Users className="w-4 h-4 text-[#0D9488]" />
            Usuarios Habilitados en el Back-Office ({users.length})
          </h2>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#0D9488]" /> Cargando equipo consultor...
          </div>
        ) : users.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No se encontraron usuarios de Back-Office registrados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-[#17324D] text-white font-display">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Consultor / Nombre</th>
                  <th className="px-4 py-3 text-left font-semibold">Correo</th>
                  <th className="px-4 py-3 text-left font-semibold">Rol</th>
                  <th className="px-4 py-3 text-left font-semibold">Último acceso</th>
                  <th className="px-4 py-3 text-right font-semibold">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {u.full_name}
                      {u.is_self && (
                        <span className="ml-2 px-2 py-0.5 rounded bg-teal-50 text-[#0D9488] text-[10px] font-semibold">
                          Tu cuenta
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600">{u.email}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2.5 py-0.5 rounded-lg text-[11px] font-semibold ${
                          u.role === 'admin'
                            ? 'bg-[#EDF3F8] text-[#17324D] border border-[#17324D]/20'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {u.role === 'admin' ? 'Administrador' : 'Consultor GS'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {u.last_sign_in_at
                        ? new Date(u.last_sign_in_at).toLocaleString('es-AR')
                        : 'Sin ingresos aún'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === u.id || u.is_self}
                          onClick={() => handleToggleRole(u)}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-medium text-slate-700 cursor-pointer disabled:opacity-40"
                          title="Cambiar rol entre Consultor y Administrador"
                        >
                          {u.role === 'admin' ? 'Pasar a Consultor' : 'Hacer Admin'}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === u.id}
                          onClick={() => handleResetPassword(u)}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-medium text-[#17324D] flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          title="Generar nueva contraseña"
                        >
                          <KeyRound className="w-3 h-3 text-[#0D9488]" /> Clave
                        </button>
                        {!u.is_self && (
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => handleDelete(u)}
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 cursor-pointer disabled:opacity-40"
                            title="Eliminar usuario"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
