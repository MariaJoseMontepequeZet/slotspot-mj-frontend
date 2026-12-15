import { almacen } from './almacen.js';
import { api, borrarToken, getToken } from './api.js';
import { REGLAS_INICIALES, calculateCharge, normalizarReglas } from './billing.js';
import { esDemo } from './modo.js';
import { readJSON } from './utils.js';

// Dos fuentes de datos:
// - Demo: todo vive en el navegador (claves cp_demo_*), sin servidor.
// - Normal: los datos vienen de la API. Aqui solo se guarda una copia en memoria
//   para pintar la interfaz; la fuente de verdad es la base de datos.

const NOMBRES = ['services', 'types', 'user', 'reglas'];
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

const remoto = { types: [], services: [], user: {}, reglas: { ...REGLAS_INICIALES } };
export const usaApi = () => !esDemo();

window.addEventListener('storage', (event) => {
    if (esDemo() && (event.key === null || CLAVES_VIGILADAS.includes(event.key))) notify();
});

const comoMonto = (valor) =>
    valor === null || valor === undefined ? null : Number(valor).toFixed(2);

export const desdeApiTipo = (tipo) => ({
    codigo: tipo.codigo,
    nombre: tipo.nombre,
    tarifa: String(tipo.tarifa_hora),
    tope: comoMonto(tipo.tope_diario),
});

export const desdeApiReglas = (reglas) =>
    normalizarReglas({
        gracia: reglas.gracia_minutos,
        fraccion: reglas.fraccion_minutos,
        cargo: reglas.cargo_boleto_perdido,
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
    boletoPerdido: Number(s.cargo_boleto_perdido) > 0,
    cargo: Number(s.cargo_boleto_perdido || 0).toFixed(2),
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
        // Si la API todavia no tiene reglas de cobro (por ejemplo, durante un despliegue), la
        // app sigue funcionando con las reglas iniciales, que cobran como antes.
        const [user, tipos, servicios, reglas] = await Promise.all([
            api.yo(),
            api.tipos(),
            api.servicios(),
            api.reglas().catch(() => null),
        ]);
        remoto.user = user;
        remoto.types = tipos.map(desdeApiTipo);
        remoto.services = servicios.map(desdeApiServicio);
        remoto.reglas = reglas ? desdeApiReglas(reglas) : { ...REGLAS_INICIALES };
        notify();
    },

    // Vuelve a leer las reglas y las tarifas, que un administrador pudo cambiar desde
    // otro equipo. Si falla, se queda con las que ya tenia.
    async refrescarCobro() {
        if (!usaApi()) return;
        try {
            const [tipos, reglas] = await Promise.all([api.tipos(), api.reglas()]);
            remoto.types = tipos.map(desdeApiTipo);
            remoto.reglas = desdeApiReglas(reglas);
        } catch {
            // Sin conexion o sin la API nueva: se cotiza con lo ultimo que se leyo.
        }
    },

    cerrarSesion() {
        borrarToken();
        remoto.types = [];
        remoto.services = [];
        remoto.user = {};
        remoto.reglas = { ...REGLAS_INICIALES };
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

    getReglas() {
        if (usaApi()) return remoto.reglas;
        return normalizarReglas(readJSON(clave('reglas'), REGLAS_INICIALES));
    },

    // En la demo cualquiera puede probar la pantalla de cobro; con la API solo el administrador.
    puedeEditarCobro() {
        return !usaApi() || remoto.user?.rol === 'admin';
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

    // Lo que se cobraria si saliera ahora, con las reglas vigentes. null si no hay tarifa.
    cotizar(servicio, boletoPerdido = false, ahora = new Date()) {
        return calculateCharge(
            servicio.entrada,
            ahora,
            servicio.tipo,
            store.getTypes(),
            store.getReglas(),
            boletoPerdido,
        );
    },

    // Devuelve el servicio finalizado, o null si el tipo no tiene tarifa.
    async darSalida(servicio, { boletoPerdido = false } = {}) {
        if (usaApi()) return reemplazarRemoto(await api.salida(servicio.id, boletoPerdido));
        const salida = new Date();
        const cobro = store.cotizar(servicio, boletoPerdido, salida);
        if (!cobro) return null;
        const finalizado = {
            ...servicio,
            estado: 'finalizado',
            total: cobro.total,
            horas: cobro.hours,
            salida: salida.toISOString(),
            slot: null,
            boletoPerdido,
            cargo: cobro.cargo,
        };
        store.updateService(finalizado);
        return finalizado;
    },

    async guardarReglas(reglas) {
        const limpias = normalizarReglas(reglas);
        if (usaApi()) {
            remoto.reglas = desdeApiReglas(
                await api.guardarReglas({
                    gracia_minutos: limpias.gracia,
                    fraccion_minutos: limpias.fraccion,
                    cargo_boleto_perdido: limpias.cargo,
                }),
            );
        } else {
            writeJSON(clave('reglas'), limpias);
        }
        notify();
        return store.getReglas();
    },

    // tope vacio o null quita el tope diario del tipo.
    async cambiarTarifa(codigo, tarifa, tope) {
        const tarifaTexto = Number(tarifa).toFixed(2);
        const topeTexto =
            tope === null || tope === undefined || String(tope).trim() === ''
                ? null
                : Number(tope).toFixed(2);
        if (topeTexto !== null && !(Number(topeTexto) > 0)) {
            throw new Error('El tope diario debe ser mayor que 0.');
        }
        if (usaApi()) {
            const tipo = desdeApiTipo(await api.cambiarTarifa(codigo, tarifaTexto, topeTexto));
            remoto.types = remoto.types.map((item) => (item.codigo === codigo ? tipo : item));
        } else {
            const tipos = store
                .getTypes()
                .map((item) =>
                    item.codigo === codigo
                        ? { ...item, tarifa: tarifaTexto, tope: topeTexto }
                        : item,
                );
            writeJSON(clave('types'), tipos);
        }
        notify();
    },

    async cambiarPassword(actual, nueva) {
        if (!usaApi()) throw new Error('demo');
        await api.cambiarPassword(actual, nueva);
    },
};
