import { type SubmitEvent, useEffect, useState } from 'react';
import { api, ApiError, type BusinessAccountView, type CodiStatus } from '../api';
import { AdminGate } from '../components/AdminGate';
import { Layout } from '../components/Layout';
import { OrderPoster } from '../components/OrderPoster';
import { useAdminSession } from '../lib/admin-session';
import { announce } from '../lib/announcer';
import { isValidClabe } from '../lib/clabe';
import { formText } from '../lib/format';

export function Account() {
  return (
    <Layout title="Cuenta CoDi del negocio">
      <AdminGate>
        <AccountSettings />
        <OrderPoster />
      </AdminGate>
    </Layout>
  );
}

const STATUS: Record<CodiStatus, { label: string; text: string }> = {
  PENDING: {
    label: 'Pendiente',
    text: 'Pey recibió tu cuenta y la enviará a Banxico. El alta tarda hasta 5 días hábiles.',
  },
  PROCESSING: { label: 'En proceso', text: 'Banxico está dando de alta tu cuenta para CoDi.' },
  ACTIVE: { label: 'Activa', text: 'Los cobros CoDi de tus clientes llegan directo a esta cuenta.' },
  ERROR: { label: 'Con error', text: 'Banxico no pudo dar de alta la cuenta.' },
};

/** Registrar la CLABE del negocio en Pey para recibir CoDi (ADR 0012). */
function AccountSettings() {
  const [account, setAccount] = useState<BusinessAccountView | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { reject } = useAdminSession();

  const fail = (err: unknown) => {
    if (err instanceof ApiError && err.status === 401) {
      reject();
      return;
    }
    setError(err instanceof Error ? err.message : 'No se pudo completar la operación');
  };

  useEffect(() => {
    api
      .bankAccount()
      .then((r) => {
        setAccount(r.account);
      })
      .catch(fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al montar
  }, []);

  const onSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const taxId = formText(data, 'taxId');
      const r = await api.registerBankAccount({
        alias: formText(data, 'alias'),
        holderName: formText(data, 'holderName'),
        clabe: formText(data, 'clabe'),
        entity: formText(data, 'entity') === 'PERSON' ? 'PERSON' : 'BUSINESS',
        ...(taxId ? { taxId } : {}),
      });
      setAccount(r.account);
      announce(`Cuenta registrada en Pey. Estado: ${STATUS[r.account.codiStatus].label}.`);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const refresh = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.refreshBankAccount();
      setAccount(r.account);
      announce(`Estado de la cuenta: ${STATUS[r.account.codiStatus].label}.`);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  if (account === undefined) return <p aria-busy="true">Cargando…</p>;

  return (
    <section className="card" aria-labelledby="account-title">
      <h1 id="account-title" tabIndex={-1}>
        Cuenta CoDi del negocio
      </h1>
      <p className="lead">
        Registra la CLABE donde quieres recibir los cobros. Pey la da de alta en Banxico para CoDi y, en
        cuanto quede activa, cada QR y cada notificación cobran a esa cuenta.
      </p>

      {account ? (
        <div className="account" data-testid="account-status">
          <p>
            <span className={`badge status-${account.codiStatus.toLowerCase()}`}>
              {STATUS[account.codiStatus].label}
            </span>{' '}
            <strong>{account.alias}</strong> · {account.bankName ?? 'Banco'} {account.clabeMasked}
          </p>
          <p>{STATUS[account.codiStatus].text}</p>
          {account.errorMessage && <p className="error-banner">{account.errorMessage}</p>}
          {account.codiStatus !== 'ACTIVE' && (
            <>
              <p className="muted">
                Pey nos avisa solo cuando la cuenta queda activa. Mientras tanto, los cobros usan la cuenta
                ligada a tu API key (si la tiene).
              </p>
              <button type="button" disabled={busy} onClick={() => void refresh()}>
                Revisar estado ahora
              </button>
            </>
          )}
        </div>
      ) : (
        <form onSubmit={(e) => void onSubmit(e)} aria-labelledby="account-title">
          <div className="field">
            <label htmlFor="alias">
              Alias <span aria-hidden="true">*</span>
            </label>
            <span id="alias-hint" className="hint">
              Para reconocerla, por ejemplo «BBVA del taller».
            </span>
            <input
              id="alias"
              name="alias"
              required
              maxLength={60}
              autoComplete="off"
              aria-describedby="alias-hint"
              data-error="alias-error"
            />
            <span id="alias-error" className="error-msg">
              Ponle un alias a la cuenta.
            </span>
          </div>
          <div className="field">
            <label htmlFor="holderName">
              Titular de la cuenta <span aria-hidden="true">*</span>
            </label>
            <span id="holder-hint" className="hint">
              Nombre completo o razón social, como aparece en el banco.
            </span>
            <input
              id="holderName"
              name="holderName"
              required
              minLength={3}
              maxLength={255}
              autoComplete="organization"
              aria-describedby="holder-hint"
              data-error="holder-error"
            />
            <span id="holder-error" className="error-msg">
              Escribe el nombre del titular.
            </span>
          </div>
          <div className="field">
            <label htmlFor="clabe">
              CLABE <span aria-hidden="true">*</span>
            </label>
            <span id="clabe-hint" className="hint">
              18 dígitos. Tu banco debe tener CoDi.
            </span>
            <input
              id="clabe"
              name="clabe"
              required
              inputMode="numeric"
              autoComplete="off"
              pattern="[\d\s\-]{18,24}"
              maxLength={24}
              aria-describedby="clabe-hint"
              data-error="clabe-error"
              onInput={(e) => {
                const el = e.currentTarget;
                const digits = el.value.replace(/\D/g, '');
                el.setCustomValidity(
                  digits.length === 18 && !isValidClabe(el.value) ? 'Dígito verificador inválido' : '',
                );
              }}
            />
            <span id="clabe-error" className="error-msg">
              Revisa la CLABE: son 18 dígitos y el último es verificador.
            </span>
          </div>
          <fieldset>
            <legend>¿De quién es la cuenta?</legend>
            <div className="segmented">
              <span>
                <input type="radio" id="entity-business" name="entity" value="BUSINESS" defaultChecked />
                <label htmlFor="entity-business">Empresa</label>
              </span>
              <span>
                <input type="radio" id="entity-person" name="entity" value="PERSON" />
                <label htmlFor="entity-person">Persona física</label>
              </span>
            </div>
          </fieldset>
          <div className="field">
            <label htmlFor="taxId">RFC (opcional)</label>
            <span id="rfc-hint" className="hint">
              12 caracteres si es empresa, 13 si es persona.
            </span>
            <input
              id="taxId"
              name="taxId"
              autoComplete="off"
              autoCapitalize="characters"
              minLength={12}
              maxLength={13}
              aria-describedby="rfc-hint"
              data-error="rfc-error"
            />
            <span id="rfc-error" className="error-msg">
              El RFC tiene 12 o 13 caracteres.
            </span>
          </div>
          <button className="primary" type="submit" disabled={busy}>
            Registrar cuenta en Pey
          </button>
        </form>
      )}
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
