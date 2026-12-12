import { sesion } from './almacen.js';

// Caddy publica la API bajo /api en el mismo dominio, asi que no hace falta CORS.
const BASE = '/api';
const CLAVE_TOKEN = 'cp_token';

export class ErrorApi extends Error {
    constructor(status, codigo, mensaje, detalle = null) {
        super(mensaje);
        this.status = status;
        this.codigo = codigo;
        this.detalle = detalle;
    }
}

export const getToken = () => sesion.getItem(CLAVE_TOKEN);
export const setToken = (token) => sesion.setItem(CLAVE_TOKEN, token);
export const borrarToken = () => sesion.removeItem(CLAVE_TOKEN);

const leerError = async (respuesta) => {
    try {
        const cuerpo = await respuesta.json();
        const error = cuerpo?.error ?? {};
        return new ErrorApi(
            respuesta.status,
            error.codigo ?? 'error_http',
            error.mensaje ?? 'No se pudo completar la operación.',
            error.detalle ?? null,
        );
    } catch {
        return new ErrorApi(respuesta.status, 'error_http', 'No se pudo completar la operación.');
    }
};

export const pedir = async (ruta, { metodo = 'GET', cuerpo, fetchFn = fetch } = {}) => {
    const cabeceras = {};
    const token = getToken();
    if (token) cabeceras.Authorization = `Bearer ${token}`;
    if (cuerpo !== undefined) cabeceras['Content-Type'] = 'application/json';

    let respuesta;
    try {
        respuesta = await fetchFn(`${BASE}${ruta}`, {
            method: metodo,
            headers: cabeceras,
            body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
        });
    } catch {
        throw new ErrorApi(0, 'sin_conexion', 'No hay conexión con el servidor.');
    }

    if (!respuesta.ok) {
        const error = await leerError(respuesta);
        // Una sesion vencida o revocada obliga a entrar de nuevo.
        if (respuesta.status === 401 && token) {
            borrarToken();
            window.dispatchEvent(new CustomEvent('sesion-expirada'));
        }
        throw error;
    }
    if (respuesta.status === 204) return null;
    return respuesta.json();
};

export const api = {
    async login(email, password) {
        const datos = await pedir('/auth/login', {
            metodo: 'POST',
            cuerpo: { email, password },
        });
        setToken(datos.access_token);
        return datos;
    },
    yo: () => pedir('/auth/yo'),
    cambiarPassword: (actual, nueva) =>
        pedir('/auth/password', {
            metodo: 'POST',
            cuerpo: { password_actual: actual, password_nueva: nueva },
        }),
    tipos: () => pedir('/tipos'),
    servicios: () => pedir('/servicios'),
    ingreso: (placa, tipoCodigo, slot) =>
        pedir('/servicios', {
            metodo: 'POST',
            cuerpo: { placa, tipo_codigo: tipoCodigo, slot },
        }),
    editar: (id, placa, tipoCodigo) =>
        pedir(`/servicios/${encodeURIComponent(id)}`, {
            metodo: 'PATCH',
            cuerpo: { placa, tipo_codigo: tipoCodigo },
        }),
    salida: (id, boletoPerdido = false) =>
        pedir(`/servicios/${encodeURIComponent(id)}/salida`, {
            metodo: 'POST',
            cuerpo: { boleto_perdido: boletoPerdido },
        }),
    reglas: () => pedir('/cobro/reglas'),
    guardarReglas: (reglas) => pedir('/cobro/reglas', { metodo: 'PUT', cuerpo: reglas }),
    cambiarTarifa: (codigo, tarifa, tope) =>
        pedir(`/tipos/${encodeURIComponent(codigo)}/tarifa`, {
            metodo: 'PUT',
            cuerpo: { tarifa_hora: tarifa, tope_diario: tope },
        }),
};
