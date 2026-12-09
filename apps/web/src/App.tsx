import { useEffect, useState } from 'react';
import { api, type ServerInfo } from './api';
import { Layout } from './components/Layout';
import { matchRoute, usePath } from './lib/router';
import { ServerInfoContext } from './lib/server-info';
import { Account } from './pages/Account';
import { Board } from './pages/Board';
import { Crew } from './pages/Crew';
import { Order } from './pages/Order';
import { Business } from './pages/Business';
import { Customer } from './pages/Customer';
import { Presenter } from './pages/Presenter';

export function App() {
  const route = matchRoute(usePath());
  const [info, setInfo] = useState<ServerInfo | null>(null);
  useEffect(() => {
    api
      .info()
      .then(setInfo)
      .catch(() => {
        setInfo(null);
      });
  }, []);

  return <ServerInfoContext value={info}>{screen(route, info)}</ServerInfoContext>;
}

function screen(route: ReturnType<typeof matchRoute>, info: ServerInfo | null) {
  switch (route.name) {
    case 'business':
      return <Business />;
    case 'board':
      return <Board />;
    case 'presenter':
      return <Presenter />;
    case 'account':
      return <Account />;
    case 'crew':
      return <Crew />;
    case 'order':
      return <Order info={info} />;
    case 'customer':
      return <Customer id={route.id} info={info} />;
    case 'notFound':
      return (
        <Layout title="Página no encontrada">
          <section className="card narrow">
            <h1 tabIndex={-1}>Página no encontrada</h1>
          </section>
        </Layout>
      );
  }
}
