import { almacen } from './almacen.js';
import { api, borrarToken, getToken } from './api.js';
import { calculateCharge } from './billing.js';
import { esDemo } from './modo.js';
import { readJSON } from './utils.js';

// Dos fuentes de datos:
// - Demo: todo vive en el navegador (claves cp_demo_*), sin servidor.
// - Normal: los datos vienen de la API. Aqui solo se guarda una copia en memoria
//   para pintar la interfaz; la fuente de verdad es la base de datos.

const NOMBRES = ['services', 'types', 'user'];
const clave = (nombre) => `${esDemo() ? 'cp_demo_' : 'cp_'}${nombre}`;
const CLAVES_VIGILADAS = NOMBRES.flatMap((nombre) => [`cp_${nombre}`, `cp_demo_${nombre}`]);

const DEFAULT_TYPES = [
    { codigo: 'MOT', nombre: 'Moto', tarifa: '5.00' },
    { codigo: 'AUT', nombre: 'Automóvil', tarifa: '15.00' },
    { codigo: 'CAM', nombre: 'Camioneta', tarifa: '20.00' },
    { codigo: 'BIC', nombre: 'Bicicleta', tarifa: '2.00' },
    { codigo: 'SCO', nombre: 'Scooter', tarifa: '3.00' },
];

// El usuario de la demo no tiene contrasena: la demo entra con un boton.
const DEMO_USER = {
    nombre: 'Visitante',
    email: 'demo@slotspotmj.com',
};

const listeners = new Set();
const notify = () => listeners.forEach((listener) => listener());
const isObject = (value) => value !== null && typeof value === 'object';
const writeJSON = (key, value) => almacen.setItem(key, JSON.stringify(value));

const remoto = { types: [], services: [], user: {} };
export const usaApi = () => !esDemo();

window.addEventListener('storage', (event) => {
    if (esDemo() && (event.key === null || CLAVES_VIGILADAS.includes(event.key))) notify();
});

export const desdeApiTipo = (tipo) => ({
    codigo: tipo.codigo,
    nombre: tipo.nombre,
    tarifa: String(tipo.tarifa_hora),
});

export const desdeApiServicio = (s) => ({
    id: s.id,
    placa: s.placa,
    tipo: s.tipo,
    tipo_codigo: s.tipo_codigo,
    slot: s.slot,
    estado: s.estado,
    entrada: s.entrada,
    salida: s.salida,
    horas: s.horas,
    total: s.total === null || s.total === undefined ? undefined : Number(s.total).toFixed(2),
});

const codigoDeTipo = (nombre) =>
    store.getTypes().find((tipo) => tipo.nombre === nombre)?.codigo ?? null;

const reemplazarRemoto = (servicio) => {
    const nuevo = desdeApiServicio(servicio);
    const resto = remoto.services.filter((item) => item.id !== nuevo.id);
    remoto.services = [nuevo, ...resto];
    notify();
    return nuevo;
};

export const store = {
    init() {
        // La version anterior guardaba un usuario con contrasena en el navegador.
        almacen.removeItem('cp_user');
        if (!esDemo()) return;
        if (store.getTypes().length === 0) writeJSON(clave('types'), DEFAULT_TYPES);
        if (!almacen.getItem(clave('services'))) writeJSON(clave('services'), []);
        if (!store.getUser().email) writeJSON(clave('user'), DEMO_USER);
    },

    async cargar() {
        if (!usaApi()) return;
        const [user, tipos, servicios] = await Promise.all([
            api.yo(),
            api.tipos(),
            api.servicios(),
        ]);
        remoto.user = user;
        remoto.types = tipos.map(desdeApiTipo);
        remoto.services = servicios.map(desdeApiServicio);
        notify();
    },

    cerrarSesion() {
        borrarToken();
        remoto.types = [];
        remoto.services = [];
        remoto.user = {};
    },

    tieneSesionApi: () => Boolean(getToken()),

    reemplazarServicios(servicios) {
        writeJSON(clave('services'), servicios);
        notify();
    },

    reiniciar() {
        NOMBRES.forEach((nombre) => almacen.removeItem(clave(nombre)));
        store.init();
        notify();
    },

    subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
    },

    getTypes() {
        if (usaApi()) return remoto.types;
        return readJSON(clave('types'), []).filter(isObject);
    },

    getServices() {
        if (usaApi()) return remoto.services;
        return readJSON(clave('services'), []).filter(isObject);
    },

    getActiveServices() {
        return store.getServices().filter((s) => s.estado === 'activo');
    },

    getFinishedServices() {
        return store.getServices().filter((s) => s.estado === 'finalizado');
    },

    getUser() {
        if (usaApi()) return remoto.user;
        return readJSON(clave('user'), {});
    },

    saveUser(user) {
        writeJSON(clave('user'), user);
        notify();
    },

    addService(service) {
        writeJSON(clave('services'), [...store.getServices(), service]);
        notify();
    },

    updateService(service) {
        const services = store.getServices();
        const index = services.findIndex((item) => item.id === service.id);
        if (index === -1) return false;
        services[index] = service;
        writeJSON(clave('services'), services);
        notify();
        return true;
    },

    // ===== Acciones (iguales para la demo y para la API) =====

    async registrarIngreso({ placa, tipo, slot }) {
        if (usaApi()) {
            return reemplazarRemoto(await api.ingreso(placa, codigoDeTipo(tipo), slot));
        }
        const servicio = {
            placa,
            tipo,
            slot,
            id: Date.now(),
            estado: 'activo',
            entrada: new Date().toISOString(),
        };
        store.addService(servicio);
        return servicio;
    },

    async editarServicio(servicio, { placa, tipo }) {
        if (usaApi()) {
            return reemplazarRemoto(await api.editar(servicio.id, placa, codigoDeTipo(tipo)));
        }
        const editado = { ...servicio, placa, tipo };
        store.updateService(editado);
        return editado;
    },

    // Devuelve el servicio finalizado, o null si el tipo no tiene tarifa.
    async darSalida(servicio) {
        if (usaApi()) return reemplazarRemoto(await api.salida(servicio.id));
        const salida = new Date();
        const cobro = calculateCharge(servicio.entrada, salida, servicio.tipo, store.getTypes());
        if (!cobro) return null;
        const finalizado = {
            ...servicio,
            estado: 'finalizado',
            total: cobro.total,
            horas: cobro.hours,
            salida: salida.toISOString(),
            slot: null,
        };
        store.updateService(finalizado);
        return finalizado;
    },

    async cambiarPassword(actual, nueva) {
        if (!usaApi()) throw new Error('demo');
        await api.cambiarPassword(actual, nueva);
    },
};
