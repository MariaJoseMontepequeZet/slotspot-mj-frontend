import { describe, expect, it } from 'vitest';
import {
    getTope,
    billableHours,
    calcularTotalCentavos,
    calculateCharge,
    getRate,
    minutosIniciados,
    normalizarReglas,
} from '../js/billing.js';

const HOUR = 60 * 60 * 1000;
const entrada = new Date('2026-11-12T10:00:00Z');
const despues = (ms) => new Date(entrada.getTime() + ms);

const types = [
    { codigo: 'AUT', nombre: 'Automóvil', tarifa: '15.00' },
    { codigo: 'MOT', nombre: 'Moto', tarifa: '5.00' },
    { codigo: 'DEC', nombre: 'Decimal', tarifa: '0.10' },
    { codigo: 'FRE', nombre: 'Gratis', tarifa: '0' },
    { codigo: 'RAR', nombre: 'NoNumerica', tarifa: 'abc' },
    { codigo: 'VAC', nombre: 'Vacia', tarifa: '' },
    { codigo: 'NUL', nombre: 'Nula', tarifa: null },
    { codigo: 'NEG', nombre: 'Negativa', tarifa: '-3' },
];

describe('billableHours', () => {
    it('cobra 1 hora como minimo con 0 minutos', () => {
        expect(billableHours(entrada, entrada)).toBe(1);
    });

    it('cobra 1 hora con 1 milisegundo', () => {
        expect(billableHours(entrada, despues(1))).toBe(1);
    });

    it('cobra 1 hora cuando pasa exactamente 1 hora', () => {
        expect(billableHours(entrada, despues(HOUR))).toBe(1);
    });

    it('cobra 2 horas cuando pasa 1 hora y 1 milisegundo', () => {
        expect(billableHours(entrada, despues(HOUR + 1))).toBe(2);
    });

    it('redondea hacia arriba 2 horas 30 minutos a 3', () => {
        expect(billableHours(entrada, despues(2.5 * HOUR))).toBe(3);
    });

    it('cobra 1 hora si la salida es anterior a la entrada', () => {
        expect(billableHours(despues(HOUR), entrada)).toBe(1);
    });

    it('cobra 1 hora si la entrada no es una fecha valida', () => {
        expect(billableHours('no-es-fecha', entrada)).toBe(1);
        expect(billableHours(undefined, entrada)).toBe(1);
    });

    it('acepta cadenas ISO', () => {
        expect(billableHours('2026-11-12T10:00:00Z', '2026-11-12T12:30:00Z')).toBe(3);
    });
});

describe('getRate', () => {
    it('lee la tarifa del tipo', () => {
        expect(getRate('Automóvil', types)).toBe(15);
        expect(getRate('Moto', types)).toBe(5);
    });

    it('acepta una tarifa de 0', () => {
        expect(getRate('Gratis', types)).toBe(0);
    });

    it('devuelve null para un tipo desconocido', () => {
        expect(getRate('Tanque', types)).toBeNull();
    });

    it('devuelve null para tarifas vacias, nulas, no numericas o negativas', () => {
        expect(getRate('Vacia', types)).toBeNull();
        expect(getRate('Nula', types)).toBeNull();
        expect(getRate('NoNumerica', types)).toBeNull();
        expect(getRate('Negativa', types)).toBeNull();
    });

    it('devuelve null si no hay tipos', () => {
        expect(getRate('Moto', [])).toBeNull();
    });
});

describe('calculateCharge', () => {
    it('calcula 1 hora de automovil', () => {
        expect(calculateCharge(entrada, despues(HOUR), 'Automóvil', types)).toEqual({
            hours: 1,
            minutes: 60,
            rate: 15,
            total: '15.00',
            cargo: '0.00',
        });
    });

    it('calcula 2 horas 30 de automovil como 3 horas', () => {
        expect(calculateCharge(entrada, despues(2.5 * HOUR), 'Automóvil', types)).toEqual({
            hours: 3,
            minutes: 150,
            rate: 15,
            total: '45.00',
            cargo: '0.00',
        });
    });

    it('cobra 2 horas de moto con 1 hora y 1 milisegundo', () => {
        expect(calculateCharge(entrada, despues(HOUR + 1), 'Moto', types).total).toBe('10.00');
    });

    it('evita errores de coma flotante con tarifas decimales', () => {
        expect(calculateCharge(entrada, despues(3 * HOUR), 'Decimal', types).total).toBe('0.30');
    });

    it('permite una tarifa de 0', () => {
        expect(calculateCharge(entrada, despues(HOUR), 'Gratis', types).total).toBe('0.00');
    });

    it('devuelve null si el tipo no tiene tarifa valida', () => {
        expect(calculateCharge(entrada, despues(HOUR), 'Tanque', types)).toBeNull();
        expect(calculateCharge(entrada, despues(HOUR), 'NoNumerica', types)).toBeNull();
        expect(calculateCharge(entrada, despues(HOUR), 'Moto', [])).toBeNull();
    });
});

// Los mismos casos que prueba calcular_total en la base de datos (db/tests/restricciones.sql),
// para que la demo y la vista previa cobren igual que el servidor.
describe('calcularTotalCentavos coincide con la base de datos', () => {
    const casos = [
        [0, 15, 0, 60, null, 0, 1500, 'sin tiempo se cobra una hora'],
        [61, 15, 0, 60, null, 0, 3000, '61 minutos son 2 horas'],
        [186, 15, 0, 60, null, 0, 6000, '3 h 6 min son 4 horas'],
        [10, 15, 15, 60, null, 0, 0, 'dentro de la gracia es gratis'],
        [15, 15, 15, 60, null, 0, 0, 'justo al terminar la gracia es gratis'],
        [16, 15, 15, 60, null, 0, 1500, 'pasada la gracia se cobra desde el inicio'],
        [70, 15, 0, 15, null, 0, 1875, '70 min en fracciones de 15'],
        [25, 5, 0, 20, null, 0, 333, 'fracciones de 20 con tarifa 5'],
        [600, 15, 0, 60, 100, 0, 10000, 'el tope limita un dia'],
        [300, 15, 0, 60, 100, 0, 7500, 'bajo el tope se cobra normal'],
        [1440, 15, 0, 60, 100, 0, 10000, '24 horas exactas son un tope'],
        [1500, 15, 0, 60, 100, 0, 11500, '25 horas son un tope y una hora'],
        [3000, 15, 0, 60, 100, 0, 23000, '50 horas son dos topes y dos horas'],
        [3000, 15, 0, 60, null, 0, 75000, 'sin tope se cobran todas las horas'],
        [1439, 2, 0, 60, 60, 0, 4800, 'tope mayor que un dia de tarifa, 23 h 59 min'],
        [1440, 2, 0, 60, 60, 0, 4800, 'tope mayor que un dia de tarifa no sube a las 24 h'],
        [1500, 2, 0, 60, 60, 0, 5000, 'tope mayor que un dia de tarifa, 25 h'],
        [30, 15, 0, 60, null, 50, 6500, 'el boleto perdido se suma'],
        [5, 15, 15, 60, null, 50, 5000, 'la gracia no perdona el boleto perdido'],
        [90, 0, 0, 60, null, 0, 0, 'tarifa cero'],
    ];
    it.each(casos)(
        '%i min, tarifa %d, gracia %i, fraccion %i, tope %s, cargo %d: %i centavos (%s)',
        (minutos, tarifa, gracia, fraccion, tope, cargo, esperado) => {
            expect(
                calcularTotalCentavos({
                    minutos,
                    tarifa: tarifa * 100,
                    gracia,
                    fraccion,
                    tope: tope === null ? null : tope * 100,
                    cargo: cargo * 100,
                }),
            ).toBe(esperado);
        },
    );
});

describe('reglas de cobro', () => {
    const conTope = [{ nombre: 'Automóvil', tarifa: '15.00', tope: '100.00' }];
    const reglas = { gracia: 15, fraccion: 15, cargo: '50.00' };

    it('cuenta cada minuto iniciado', () => {
        expect(minutosIniciados(entrada, despues(1))).toBe(1);
        expect(minutosIniciados(entrada, despues(60 * 1000))).toBe(1);
        expect(minutosIniciados(entrada, entrada)).toBe(0);
        expect(minutosIniciados(despues(HOUR), entrada)).toBe(0);
    });

    it('aplica gracia, fraccion y boleto perdido', () => {
        const dentro = calculateCharge(
            entrada,
            despues(10 * 60 * 1000),
            'Automóvil',
            types,
            reglas,
        );
        expect(dentro.total).toBe('0.00');
        const fuera = calculateCharge(entrada, despues(70 * 60 * 1000), 'Automóvil', types, reglas);
        expect(fuera.total).toBe('18.75');
        const perdido = calculateCharge(
            entrada,
            despues(70 * 60 * 1000),
            'Automóvil',
            types,
            reglas,
            true,
        );
        expect(perdido).toMatchObject({ total: '68.75', cargo: '50.00' });
    });

    it('un tope de cero cuenta como sin tope', () => {
        const topeCero = [{ nombre: 'Automóvil', tarifa: '15.00', tope: '0' }];
        expect(getTope('Automóvil', topeCero)).toBeNull();
    });

    it('aplica el tope diario del tipo', () => {
        expect(calculateCharge(entrada, despues(25 * HOUR), 'Automóvil', conTope).total).toBe(
            '115.00',
        );
    });

    it('normaliza reglas invalidas a las iniciales', () => {
        expect(normalizarReglas({ gracia: -1, fraccion: 7, cargo: '-3' })).toEqual({
            gracia: 0,
            fraccion: 60,
            cargo: '0.00',
        });
        expect(normalizarReglas({ gracia: '10', fraccion: '30', cargo: '2.5' })).toEqual({
            gracia: 10,
            fraccion: 30,
            cargo: '2.50',
        });
        expect(normalizarReglas()).toEqual({ gracia: 0, fraccion: 60, cargo: '0.00' });
    });
});
