import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activarDemo } from '../js/modo.js';
import { store } from '../js/store.js';
import { translations } from '../js/i18n.js';
import {
    NOMBRE_NEGOCIO,
    htmlRecibo,
    htmlTicketEntrada,
    impresora,
    minutosEntre,
    textoDuracion,
} from '../js/ticket.js';
import '../js/components/EntryForm.js';
import '../js/components/IncomeReports.js';

const t = translations.es;
const esperar = () => new Promise((resolver) => setTimeout(resolver, 0));

const ACTIVO = {
    id: 42,
    placa: 'P-123ABC',
    tipo: 'Automóvil',
    slot: 3,
    entrada: '2026-12-13T15:00:00Z',
};

const FINALIZADO = {
    ...ACTIVO,
    slot: null,
    salida: '2026-12-13T16:10:00Z',
    total: '45.00',
    cargo: '0.00',
};

describe('ticket de entrada', () => {
    it('muestra el negocio, el numero, la placa, el tipo y el espacio', () => {
        const html = htmlTicketEntrada(ACTIVO, t, 'es');
        expect(html).toContain(NOMBRE_NEGOCIO);
        expect(html).toContain('TICKET DE ENTRADA');
        expect(html).toContain('N.° 42');
        expect(html).toContain('P-123ABC');
        expect(html).toContain('Automóvil');
        expect(html).toContain('<td>3</td>');
        expect(html).toContain('Conserve este ticket para retirar su vehículo.');
    });

    it('avisa el cargo por boleto perdido cuando hay uno', () => {
        const html = htmlTicketEntrada(ACTIVO, t, 'es', '50.00');
        expect(html).toContain('se cobra un cargo de Q50.00');
    });

    it('escapa lo que viene de los datos', () => {
        const html = htmlTicketEntrada({ ...ACTIVO, placa: '<b>x</b>' }, t, 'es');
        expect(html).not.toContain('<b>x</b>');
        expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    });

    it('sin espacio ni fecha muestra guiones', () => {
        const html = htmlTicketEntrada({ id: 1, placa: 'M-1AB', tipo: 'Moto' }, t, 'en');
        expect(html).toContain('<td>--</td>');
    });
});

describe('recibo de pago', () => {
    it('muestra estancia, total y que no es factura', () => {
        const html = htmlRecibo(FINALIZADO, t, 'es');
        expect(html).toContain('RECIBO DE PAGO');
        expect(html).toContain('1 h 10 min');
        expect(html).toContain('Q45.00');
        expect(html).toContain('No es factura');
        expect(html).not.toContain('Boleto perdido');
    });

    it('detalla el cargo por boleto perdido', () => {
        const html = htmlRecibo({ ...FINALIZADO, total: '95.00', cargo: '50.00' }, t, 'es');
        expect(html).toContain('Boleto perdido');
        expect(html).toContain('Q50.00');
        expect(html).toContain('Q95.00');
    });

    it('cuenta los minutos iniciados', () => {
        expect(minutosEntre('2026-01-01T10:00:00Z', '2026-01-01T10:00:01Z')).toBe(1);
        expect(minutosEntre('2026-01-01T10:00:00Z', null)).toBe(0);
        expect(minutosEntre('2026-01-01T10:00:00Z', '2026-01-01T09:00:00Z')).toBe(0);
        expect(textoDuracion(25)).toBe('25 min');
        expect(textoDuracion(130)).toBe('2 h 10 min');
    });
});

describe('impresora', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('imprime en un marco oculto y lo quita despues', () => {
        vi.useFakeTimers();
        const marco = impresora.imprimir(
            '<!DOCTYPE html><html><body><p id="x">hola</p></body></html>',
        );
        // jsdom no imprime de verdad, asi que el aviso afterprint se envia a mano.
        expect(marco.contentDocument.getElementById('x').textContent).toBe('hola');
        expect(marco.getAttribute('aria-hidden')).toBe('true');
        expect(document.body.contains(marco)).toBe(true);
        marco.contentWindow.dispatchEvent(new Event('afterprint'));
        vi.advanceTimersByTime(1000);
        expect(document.body.contains(marco)).toBe(false);
    });

    it('quita el marco aunque el navegador no avise afterprint', () => {
        vi.useFakeTimers();
        const marco = impresora.imprimir('<p>hola</p>');
        vi.advanceTimersByTime(60000);
        expect(document.body.contains(marco)).toBe(false);
    });
});

describe('ticket y recibo en la app (demo)', () => {
    let formulario;
    let imprimir;

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        activarDemo();
        store.init();
        imprimir = vi.spyOn(impresora, 'imprimir').mockImplementation(() => null);
        formulario = document.createElement('entry-form');
        document.body.appendChild(formulario);
    });

    afterEach(() => {
        formulario.remove();
        vi.restoreAllMocks();
        sessionStorage.clear();
    });

    const $ = (id) => formulario.shadowRoot.getElementById(id);

    const registrar = async () => {
        $('placaNums').value = '123';
        $('placaLetters').value = 'ABC';
        $('slot').value = '4';
        $('mainBtn').click();
        await esperar();
    };

    it('al registrar un ingreso ofrece imprimir el ticket', async () => {
        await registrar();
        expect($('printBar').hidden).toBe(false);
        expect($('printBar').textContent).toContain('Ingreso registrado: P-123ABC');
        $('printBtn').click();
        expect(imprimir).toHaveBeenCalledTimes(1);
        expect(imprimir.mock.calls[0][0]).toContain('TICKET DE ENTRADA');
        expect(imprimir.mock.calls[0][0]).toContain('<td>4</td>');
    });

    it('el aviso se puede cerrar', async () => {
        await registrar();
        $('printClose').click();
        expect($('printBar').hidden).toBe(true);
        formulario.imprimirUltimo();
        expect(imprimir).not.toHaveBeenCalled();
    });

    it('al dar salida ofrece el recibo con el total cobrado', async () => {
        await registrar();
        formulario.editMode = store.getActiveServices()[0];
        expect($('printBar').hidden).toBe(true);
        $('exitBtn').click();
        await esperar();
        expect($('printBar').textContent).toContain('Salida registrada: P-123ABC, total Q15.00');
        $('printBtn').click();
        expect(imprimir.mock.calls[0][0]).toContain('RECIBO DE PAGO');
        expect(imprimir.mock.calls[0][0]).toContain('Q15.00');
    });

    it('el recibo de una salida con boleto perdido muestra el cargo', async () => {
        await store.guardarReglas({ gracia: 0, fraccion: 60, cargo: '50' });
        await registrar();
        formulario.editMode = store.getActiveServices()[0];
        $('lostTicket').checked = true;
        $('lostTicket').onchange();
        $('exitBtn').click();
        await esperar();
        $('printBtn').click();
        expect(imprimir.mock.calls[0][0]).toContain('Boleto perdido');
        expect(imprimir.mock.calls[0][0]).toContain('Q65.00');
    });

    it('un vehiculo dentro puede reimprimir su ticket', async () => {
        await registrar();
        formulario.editMode = store.getActiveServices()[0];
        $('reprintBtn').click();
        expect(imprimir.mock.calls[0][0]).toContain('TICKET DE ENTRADA');
        expect(imprimir.mock.calls[0][0]).toContain('P-123ABC');
    });

    it('el historial imprime el recibo de cada salida', async () => {
        await registrar();
        formulario.editMode = store.getActiveServices()[0];
        $('exitBtn').click();
        await esperar();
        const reporte = document.createElement('income-reports');
        document.body.appendChild(reporte);
        const botones = reporte.shadowRoot.querySelectorAll('.receipt-btn');
        expect(botones).toHaveLength(1);
        botones[0].click();
        expect(imprimir.mock.calls.at(-1)[0]).toContain('RECIBO DE PAGO');
        reporte.remove();
    });
});
