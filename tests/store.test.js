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

        it('aplica en la demo las reglas y el boleto perdido guardados', async () => {
            await store.guardarReglas({ gracia: 15, fraccion: 15, cargo: '50' });
            await store.cambiarTarifa('AUT', '20', '');
            expect(store.getReglas()).toEqual({ gracia: 15, fraccion: 15, cargo: '50.00' });
            const ingreso = await store.registrarIngreso({
                placa: 'P-123ABC',
                tipo: 'Automóvil',
                slot: 4,
            });
            const finalizado = await store.darSalida(ingreso, { boletoPerdido: true });
            // Sale dentro de la gracia: solo paga el boleto perdido.
            expect(finalizado).toMatchObject({ total: '50.00', boletoPerdido: true });
        });

        it('la demo se puede editar y restablecer las reglas', async () => {
            expect(store.puedeEditarCobro()).toBe(true);
            await store.guardarReglas({ gracia: 5, fraccion: 30, cargo: '1' });
            await store.cambiarTarifa('MOT', '6', '30');
            expect(store.getTypes().find((t) => t.codigo === 'MOT')).toMatchObject({
                tarifa: '6.00',
                tope: '30.00',
            });
            store.reiniciar();
            expect(store.getReglas()).toEqual({ gracia: 0, fraccion: 60, cargo: '0.00' });
            expect(store.getTypes().find((t) => t.codigo === 'MOT').tarifa).toBe('5.00');
        });

        it('ignora reglas guardadas que no son validas', () => {
            localStorage.setItem(
                'cp_demo_reglas',
                JSON.stringify({ gracia: 999, fraccion: 7, cargo: 'x' }),
            );
            expect(store.getReglas()).toEqual({ gracia: 0, fraccion: 60, cargo: '0.00' });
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
        {
            id: 1,
            codigo: 'AUT',
            nombre: 'Automóvil',
            prefijo_placa: 'P',
            tarifa_hora: '15.00',
            tope_diario: null,
        },
        {
            id: 2,
            codigo: 'MOT',
            nombre: 'Moto',
            prefijo_placa: 'M',
            tarifa_hora: '5.00',
            tope_diario: '40.00',
        },
    ];
    const REGLAS = {
        gracia_minutos: 15,
        fraccion_minutos: 30,
        cargo_boleto_perdido: '50.00',
        actualizado_en: '2026-12-12T10:00:00Z',
    };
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
            if (url === '/api/cobro/reglas' && opciones.method === 'GET') return respuesta(REGLAS);
            if (url === '/api/cobro/reglas')
                return respuesta({ ...REGLAS, ...JSON.parse(opciones.body) });
            if (url === '/api/tipos/AUT/tarifa') {
                const cuerpo = JSON.parse(opciones.body);
                return respuesta({ ...TIPOS[0], ...cuerpo });
            }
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
            { codigo: 'AUT', nombre: 'Automóvil', tarifa: '15.00', tope: null },
            { codigo: 'MOT', nombre: 'Moto', tarifa: '5.00', tope: '40.00' },
        ]);
        expect(store.getReglas()).toEqual({ gracia: 15, fraccion: 30, cargo: '50.00' });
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

    it('darSalida envia si el boleto se perdio', async () => {
        await store.cargar();
        await store.darSalida(store.getActiveServices()[0], { boletoPerdido: true });
        const llamada = fetchMock.mock.calls.find(([url]) => url === '/api/servicios/7/salida');
        expect(JSON.parse(llamada[1].body)).toEqual({ boleto_perdido: true });
    });

    it('guardarReglas envia los nombres que espera la API', async () => {
        await store.cargar();
        const reglas = await store.guardarReglas({ gracia: 5, fraccion: 15, cargo: '20' });
        const llamada = fetchMock.mock.calls.find(
            ([url, op]) => url === '/api/cobro/reglas' && op.method === 'PUT',
        );
        expect(JSON.parse(llamada[1].body)).toEqual({
            gracia_minutos: 5,
            fraccion_minutos: 15,
            cargo_boleto_perdido: '20.00',
        });
        expect(reglas).toEqual({ gracia: 5, fraccion: 15, cargo: '20.00' });
    });

    it('cambiarTarifa envia tarifa y tope, y null quita el tope', async () => {
        await store.cargar();
        await store.cambiarTarifa('AUT', '12.5', '');
        const llamada = fetchMock.mock.calls.find(([url]) => url === '/api/tipos/AUT/tarifa');
        expect(llamada[1].method).toBe('PUT');
        expect(JSON.parse(llamada[1].body)).toEqual({ tarifa_hora: '12.50', tope_diario: null });
        expect(store.getTypes()[0]).toMatchObject({ tarifa: '12.50', tope: null });
    });

    it('si la API no tiene reglas de cobro, sigue con las reglas iniciales', async () => {
        const normal = fetchMock.getMockImplementation();
        fetchMock.mockImplementation(async (url, opciones) =>
            url === '/api/cobro/reglas'
                ? respuesta({ error: { codigo: 'no_encontrado', mensaje: 'No existe.' } }, 404)
                : normal(url, opciones),
        );
        await store.cargar();
        expect(store.getReglas()).toEqual({ gracia: 0, fraccion: 60, cargo: '0.00' });
        expect(store.getActiveServices()).toHaveLength(1);
    });

    it('refrescarCobro trae las reglas y tarifas vigentes, y si falla se queda con las que tenia', async () => {
        await store.cargar();
        const normal = fetchMock.getMockImplementation();
        fetchMock.mockImplementation(async (url, opciones) =>
            url === '/api/cobro/reglas'
                ? respuesta({ ...REGLAS, cargo_boleto_perdido: '75.00' })
                : normal(url, opciones),
        );
        await store.refrescarCobro();
        expect(store.getReglas().cargo).toBe('75.00');
        fetchMock.mockImplementation(async () => {
            throw new TypeError('sin red');
        });
        await store.refrescarCobro();
        expect(store.getReglas().cargo).toBe('75.00');
        expect(store.getTypes()).toHaveLength(2);
    });

    it('cambiarTarifa no acepta un tope de cero', async () => {
        await store.cargar();
        await expect(store.cambiarTarifa('AUT', '10', '0')).rejects.toThrow();
        expect(fetchMock.mock.calls.some(([url]) => url === '/api/tipos/AUT/tarifa')).toBe(false);
    });

    it('solo el administrador ve la pantalla de cobro', async () => {
        await store.cargar();
        expect(store.puedeEditarCobro()).toBe(false);
        fetchMock.mockImplementationOnce(async () =>
            respuesta({ nombre: 'Ana', email: 'ana@x.com', rol: 'admin' }),
        );
        await store.cargar();
        expect(store.puedeEditarCobro()).toBe(true);
    });

    it('cambiarPassword llama a la API', async () => {
        await store.cargar();
        await store.cambiarPassword('vieja', 'nueva-clave').catch(() => {});
        expect(fetchMock.mock.calls.some(([url]) => url === '/api/auth/password')).toBe(true);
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
        expect(store.getReglas()).toEqual({ gracia: 0, fraccion: 60, cargo: '0.00' });
    });

    it('convierte el total numerico de la API a texto con dos decimales', () => {
        expect(desdeApiServicio({ ...ACTIVO, total: '7.5' }).total).toBe('7.50');
        expect(desdeApiServicio(ACTIVO).total).toBeUndefined();
    });
});
