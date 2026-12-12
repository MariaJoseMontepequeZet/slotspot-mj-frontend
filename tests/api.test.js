import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, getToken, pedir, setToken } from '../js/api.js';

const respuesta = (cuerpo, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => cuerpo,
});

describe('cliente de la API', () => {
    beforeEach(() => sessionStorage.clear());
    afterEach(() => vi.unstubAllGlobals());

    it('login guarda el token en la sesion del navegador', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => respuesta({ access_token: 'abc', expires_in: 3600 })),
        );
        await api.login('a@b.com', 'clave');
        expect(getToken()).toBe('abc');
        expect(localStorage.getItem('cp_token')).toBeNull();
    });

    it('un 401 con sesion borra el token y avisa', async () => {
        setToken('vencido');
        const aviso = vi.fn();
        window.addEventListener('sesion-expirada', aviso);
        const fetchFn = async () =>
            respuesta({ error: { codigo: 'token_expirado', mensaje: 'Expiró.' } }, 401);
        await expect(pedir('/tipos', { fetchFn })).rejects.toMatchObject({
            status: 401,
            codigo: 'token_expirado',
        });
        expect(getToken()).toBeNull();
        expect(aviso).toHaveBeenCalledTimes(1);
        window.removeEventListener('sesion-expirada', aviso);
    });

    it('un fallo de red da un error claro', async () => {
        const fetchFn = async () => {
            throw new TypeError('Failed to fetch');
        };
        await expect(pedir('/tipos', { fetchFn })).rejects.toMatchObject({
            codigo: 'sin_conexion',
        });
    });

    it('una respuesta sin JSON da un error generico', async () => {
        const fetchFn = async () => ({
            ok: false,
            status: 502,
            json: async () => {
                throw new SyntaxError('no json');
            },
        });
        await expect(pedir('/tipos', { fetchFn })).rejects.toMatchObject({ status: 502 });
    });

    it('204 devuelve null', async () => {
        const fetchFn = async () => ({ ok: true, status: 204 });
        expect(await pedir('/auth/password', { metodo: 'POST', cuerpo: {}, fetchFn })).toBeNull();
    });

    it('salida, reglas y tarifas usan la ruta y el cuerpo esperados', async () => {
        const fetchMock = vi.fn(async () => respuesta({}));
        vi.stubGlobal('fetch', fetchMock);
        await api.salida(7);
        await api.salida(7, true);
        await api.reglas();
        await api.guardarReglas({ gracia_minutos: 5 });
        await api.cambiarTarifa('AUT', '12.00', null);
        const llamadas = fetchMock.mock.calls.map(([url, op]) => [url, op.method, op.body]);
        expect(llamadas).toEqual([
            ['/api/servicios/7/salida', 'POST', '{"boleto_perdido":false}'],
            ['/api/servicios/7/salida', 'POST', '{"boleto_perdido":true}'],
            ['/api/cobro/reglas', 'GET', undefined],
            ['/api/cobro/reglas', 'PUT', '{"gracia_minutos":5}'],
            ['/api/tipos/AUT/tarifa', 'PUT', '{"tarifa_hora":"12.00","tope_diario":null}'],
        ]);
    });
});
