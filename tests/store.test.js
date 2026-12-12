import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../js/api.js';
import { activarDemo } from '../js/modo.js';
import { desdeApiServicio, store } from '../js/store.js';

const servicio = (id, estado = 'activo', extra = {}) => ({
    id,
    placa: 'P-' + String(id).padStart(3, '0') + 'AAA',
    tipo: 'Moto',
    slot: id,
    estado,
    entrada: '2026-11-12T10:00:00.000Z',
    ...extra,
});

const respuesta = (cuerpo, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => cuerpo,
});

describe('store en la demo (datos en el navegador)', () => {
    let listener;
    let unsubscribe;

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        activarDemo();
        listener = vi.fn();
        unsubscribe = store.subscribe(listener);
    });

    afterEach(() => {
        unsubscribe();
        sessionStorage.clear();
    });

    describe('init', () => {
        it('siembra tipos, servicios y el usuario de la demo sin contrasena', () => {
            store.init();
            expect(store.getTypes()).toHaveLength(5);
            expect(store.getServices()).toEqual([]);
            expect(store.getUser().email).toBe('demo@slotspotmj.com');
            expect(store.getUser()).not.toHaveProperty('password');
        });

        it('repite la siembra sin duplicar datos', () => {
            store.init();
            store.init();
            expect(store.getTypes()).toHaveLength(5);
        });

        it('recrea tipos vacios y un usuario invalido', () => {
            localStorage.setItem('cp_demo_types', '[]');
            localStorage.setItem('cp_demo_user', 'null');
            store.init();
            expect(store.getTypes()).toHaveLength(5);
            expect(store.getUser().email).toBe('demo@slotspotmj.com');
        });

        it('borra el usuario con contrasena que guardaba la version anterior', () => {
            localStorage.setItem('cp_user', JSON.stringify({ email: 'a@b.c', password: 'x' }));
            store.init();
            expect(localStorage.getItem('cp_user')).toBeNull();
        });

        it('conserva las tarifas personalizadas', () => {
            localStorage.setItem(
                'cp_demo_types',
                JSON.stringify([{ codigo: 'MOT', nombre: 'Moto', tarifa: '9.00' }]),
            );
            store.init();
            expect(store.getTypes()).toEqual([{ codigo: 'MOT', nombre: 'Moto', tarifa: '9.00' }]);
        });
    });

    describe('lecturas', () => {
        it('ignora elementos que no son objetos', () => {
            localStorage.setItem(
                'cp_demo_services',
                JSON.stringify([servicio(1), null, 5, 'texto']),
            );
            expect(store.getServices()).toEqual([servicio(1)]);
        });

        it('devuelve una lista vacia si el JSON esta danado', () => {
            localStorage.setItem('cp_demo_services', '{{no es json');
            expect(store.getServices()).toEqual([]);
        });

        it('separa servicios activos y finalizados', () => {
            localStorage.setItem(
                'cp_demo_services',
                JSON.stringify([servicio(1), servicio(2, 'finalizado'), servicio(3)]),
            );
            expect(store.getActiveServices().map((s) => s.id)).toEqual([1, 3]);
            expect(store.getFinishedServices().map((s) => s.id)).toEqual([2]);
        });
    });

    describe('escrituras', () => {
        it('addService guarda el servicio y notifica', () => {
            store.addService(servicio(1));
            expect(store.getServices()).toEqual([servicio(1)]);
            expect(listener).toHaveBeenCalledTimes(1);
        });

        it('updateService devuelve false y no notifica si el id no existe', () => {
            store.addService(servicio(1));
            listener.mockClear();
            expect(store.updateService(servicio(99))).toBe(false);
            expect(listener).not.toHaveBeenCalled();
        });

        it('saveUser guarda el usuario y notifica', () => {
            store.saveUser({ nombre: 'Maria', email: 'm@x.com' });
            expect(store.getUser()).toEqual({ nombre: 'Maria', email: 'm@x.com' });
            expect(listener).toHaveBeenCalledTimes(1);
        });

        it('reiniciar borra los datos, los vuelve a sembrar y avisa', () => {
            store.init();
            store.addService(servicio(1));
            listener.mockClear();
            store.reiniciar();
            expect(store.getServices()).toEqual([]);
            expect(store.getTypes()).toHaveLength(5);
            expect(listener).toHaveBeenCalledTimes(1);
        });
    });

    describe('acciones', () => {
        beforeEach(() => store.init());

        it('registra un ingreso, lo edita y le da salida con el cobro', async () => {
            const ingreso = await store.registrarIngreso({
                placa: 'P-123ABC',
                tipo: 'Automóvil',
                slot: 4,
            });
            expect(store.getActiveServices()).toHaveLength(1);

            const editado = await store.editarServicio(ingreso, {
                placa: 'M-123ABC',
                tipo: 'Moto',
            });
            expect(store.getActiveServices()[0]).toMatchObject({ placa: 'M-123ABC', tipo: 'Moto' });

            const finalizado = await store.darSalida(editado);
            expect(finalizado).toMatchObject({ estado: 'finalizado', slot: null, total: '5.00' });
            expect(store.getActiveServices()).toHaveLength(0);
        });

        it('darSalida devuelve null si el tipo no tiene tarifa', async () => {
            const ingreso = await store.registrarIngreso({ placa: 'X-1', tipo: 'Otro', slot: 1 });
            expect(await store.darSalida(ingreso)).toBeNull();
        });

        it('no permite cambiar la contrasena en la demo', async () => {
            await expect(store.cambiarPassword('a', 'b')).rejects.toThrow();
        });
    });

    describe('suscripciones', () => {
        it('la funcion devuelta cancela la suscripcion', () => {
            unsubscribe();
            store.addService(servicio(1));
            expect(listener).not.toHaveBeenCalled();
        });

        it.each(['cp_demo_services', 'cp_demo_types', 'cp_demo_user', null])(
            'notifica cuando otra pestana cambia %s',
            (clave) => {
                window.dispatchEvent(new StorageEvent('storage', { key: clave }));
                expect(listener).toHaveBeenCalledTimes(1);
            },
        );

        it('ignora claves que no son de la aplicacion', () => {
            window.dispatchEvent(new StorageEvent('storage', { key: 'otra_clave' }));
            expect(listener).not.toHaveBeenCalled();
        });
    });
});

describe('store con la API', () => {
    const TIPOS = [
        { id: 1, codigo: 'AUT', nombre: 'Automóvil', prefijo_placa: 'P', tarifa_hora: '15.00' },
        { id: 2, codigo: 'MOT', nombre: 'Moto', prefijo_placa: 'M', tarifa_hora: '5.00' },
    ];
    const ACTIVO = {
        id: 7,
        placa: 'P-123ABC',
        tipo_codigo: 'AUT',
        tipo: 'Automóvil',
        slot: 3,
        estado: 'activo',
        entrada: '2026-12-11T10:00:00Z',
        salida: null,
        horas: null,
        tarifa_hora: null,
        total: null,
    };
    let fetchMock;

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        setToken('token-de-prueba');
        fetchMock = vi.fn(async (url, opciones) => {
            if (url === '/api/auth/yo') return respuesta({ nombre: 'Ana', email: 'ana@x.com' });
            if (url === '/api/tipos') return respuesta(TIPOS);
            if (url === '/api/servicios' && opciones.method === 'GET') return respuesta([ACTIVO]);
            if (url === '/api/servicios') return respuesta({ ...ACTIVO, id: 8, slot: 5 }, 201);
            if (url === '/api/servicios/7/salida') {
                return respuesta({ ...ACTIVO, estado: 'finalizado', slot: null, total: '30.00' });
            }
            return respuesta({ error: { codigo: 'no_encontrado', mensaje: 'No existe.' } }, 404);
        });
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        store.cerrarSesion();
        vi.unstubAllGlobals();
        sessionStorage.clear();
    });

    it('init no siembra nada en el navegador', () => {
        store.init();
        expect(localStorage.getItem('cp_types')).toBeNull();
        expect(localStorage.getItem('cp_services')).toBeNull();
    });

    it('cargar trae usuario, tipos y servicios con el token', async () => {
        await store.cargar();
        expect(store.getUser().nombre).toBe('Ana');
        expect(store.getTypes()).toEqual([
            { codigo: 'AUT', nombre: 'Automóvil', tarifa: '15.00' },
            { codigo: 'MOT', nombre: 'Moto', tarifa: '5.00' },
        ]);
        expect(store.getActiveServices()[0]).toMatchObject({ id: 7, placa: 'P-123ABC', slot: 3 });
        const [, opciones] = fetchMock.mock.calls[0];
        expect(opciones.headers.Authorization).toBe('Bearer token-de-prueba');
    });

    it('registrarIngreso envia el codigo del tipo y guarda la respuesta', async () => {
        await store.cargar();
        await store.registrarIngreso({ placa: 'P-999ZZZ', tipo: 'Automóvil', slot: 5 });
        const llamada = fetchMock.mock.calls.find(
            ([url, op]) => url === '/api/servicios' && op.method === 'POST',
        );
        expect(JSON.parse(llamada[1].body)).toEqual({
            placa: 'P-999ZZZ',
            tipo_codigo: 'AUT',
            slot: 5,
        });
        expect(store.getActiveServices().map((s) => s.id)).toEqual([8, 7]);
    });

    it('darSalida usa el cobro que calcula el servidor', async () => {
        await store.cargar();
        const finalizado = await store.darSalida(store.getActiveServices()[0]);
        expect(finalizado).toMatchObject({ estado: 'finalizado', total: '30.00' });
        expect(store.getActiveServices()).toHaveLength(0);
    });

    it('propaga el mensaje de error de la API', async () => {
        await store.cargar();
        await expect(
            store.editarServicio({ id: 99 }, { placa: 'P-1', tipo: 'Moto' }),
        ).rejects.toThrow('No existe.');
    });

    it('cerrarSesion borra el token y los datos en memoria', async () => {
        await store.cargar();
        store.cerrarSesion();
        expect(store.tieneSesionApi()).toBe(false);
        expect(store.getServices()).toEqual([]);
    });

    it('convierte el total numerico de la API a texto con dos decimales', () => {
        expect(desdeApiServicio({ ...ACTIVO, total: '7.5' }).total).toBe('7.50');
        expect(desdeApiServicio(ACTIVO).total).toBeUndefined();
    });
});
