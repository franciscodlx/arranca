import { type SubmitEvent, type ReactNode, useState } from 'react';
import { session } from '../api';

/** Pide el token del negocio una vez por sesión del navegador (sessionStorage). */
export function AdminGate({ children }: { children: ReactNode }) {
  const [token, setToken] = useState(session.token());
  if (token) return <>{children}</>;
  const onSubmit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const value = new FormData(e.currentTarget).get('token');
    if (typeof value === 'string' && value.trim()) {
      session.save(value.trim());
      setToken(value.trim());
    }
  };
  return (
    <section className="card narrow" aria-labelledby="gate-title">
      <h1 id="gate-title" tabIndex={-1}>
        Entrar como negocio
      </h1>
      <form onSubmit={onSubmit}>
        <div className="field">
          <label htmlFor="token">Token del negocio</label>
          <span id="token-hint" className="hint">
            Es el ADMIN_TOKEN de tu .env. Solo se guarda en esta pestaña.
          </span>
          <input
            id="token"
            name="token"
            type="password"
            autoComplete="current-password"
            required
            aria-describedby="token-hint"
            data-error="token-error"
          />
          <span id="token-error" className="error-msg">
            Escribe el token del negocio.
          </span>
        </div>
        <button className="primary" type="submit">
          Entrar
        </button>
      </form>
    </section>
  );
}
