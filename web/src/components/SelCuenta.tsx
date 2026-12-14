// Con qué cuenta paga un agente: tu propio inicio de sesión o una clave de API. Un desplegable, porque con
// cuatro o cinco cuentas los botones en fila no caben (se partían en tres líneas y no se leía cuál estaba puesta).
import { Icon } from '../icons';
import { abrirAjustes } from '../ajustes-estado';
import { MenuItem, Popover, useMenu } from './ui';

export type Cuenta = { id: string; label: string; ok?: boolean };

export function SelCuenta({ cuentas, value, onChange, style }: { cuentas: Cuenta[]; value: string; onChange: (id: string) => void; style?: React.CSSProperties }) {
  const menu = useMenu();
  const actual = cuentas.find((c) => c.id === value);
  return <>
    <button type="button" className="pick sel-cuenta" style={style} onClick={menu.open} title="Con qué cuenta trabaja">
      <Icon n={value ? 'lock' : 'user'} size={14} />{actual?.label || 'Elegir cuenta'}{value && <span className="t3">· clave de API</span>}<span className="t2"><Icon n="updown" size={13} /></span>
    </button>
    {menu.anchor && <Popover anchor={menu.anchor} onClose={menu.close}>
      <div className="mh">Cuenta</div>
      {cuentas.map((c) => <div key={c.id || 'propia'} className={c.ok === false ? 'mi-off' : undefined}>
        <MenuItem label={c.label} on={c.id === value}
          hint={c.ok === false ? 'Sin clave: toca para añadirla' : c.id ? 'Con tu clave de API, pagas por uso' : 'La del propio agente'}
          onClick={() => { menu.close(); if (c.ok === false) abrirAjustes('agentes'); else onChange(c.id); }} />
      </div>)}
    </Popover>}
  </>;
}
