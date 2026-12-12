import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { activarDemo } from '../js/modo.js';
import { store } from '../js/store.js';
import { montoValido } from '../js/components/BillingSettings.js';
import '../js/components/EntryForm.js';

const esperar = () => new Promise((resolver) => setTimeout(resolver, 0));

describe('pantalla de reglas de cobro (demo)', () => {
    let pantalla;

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        activarDemo();
        store.init();
        pantalla = document.createElement('billing-settings');
        document.body.appendChild(pantalla);
    });

    afterEach(() => {
        pantalla.remove();
        sessionStorage.clear();
    });

    const $ = (id) => pantalla.shadowRoot.getElementById(id);

    it('muestra las reglas iniciales y una fila por tipo', () => {
        expect($('gracia').value).toBe('0');
        expect($('fraccion').value).toBe('60');
        expect($('cargo').value).toBe('0.00');
        expect(pantalla.shadowRoot.querySelectorAll('tbody tr')).toHaveLength(5);
        expect($('ejemplo').textContent).toContain('Q30.00');
    });

    it('el ejemplo cambia al editar las reglas', () => {
        $('fraccion').value = '15';
        $('fraccion').oninput();
        expect($('ejemplo').textContent).toContain('Q18.75');
    });

    it('guarda las reglas', async () => {
        $('gracia').value = '10';
        $('fraccion').value = '30';
        $('cargo').value = '25';
        $('saveRules').click();
        await esperar();
        expect(store.getReglas()).toEqual({ gracia: 10, fraccion: 30, cargo: '25.00' });
        expect($('billingMsg').hidden).toBe(false);
        expect($('billingMsg').className).toContain('msg-success');
    });

    it('rechaza una gracia o un cargo no validos sin guardar', async () => {
        $('gracia').value = '500';
        $('saveRules').click();
        await esperar();
        expect($('billingMsg').className).toContain('msg-error');
        $('gracia').value = '5';
        $('cargo').value = 'abc';
        $('saveRules').click();
        await esperar();
        expect($('billingMsg').className).toContain('msg-error');
        expect(store.getReglas().gracia).toBe(0);
    });

    it('guarda tarifa y tope de un tipo, y vacio quita el tope', async () => {
        const fila = () => pantalla.shadowRoot.querySelector('tr[data-codigo="AUT"]');
        fila().querySelector('.tarifa').value = '12.50';
        fila().querySelector('.tope').value = '80';
        fila().querySelector('.row-btn').click();
        await esperar();
        expect(store.getTypes().find((t) => t.codigo === 'AUT')).toMatchObject({
            tarifa: '12.50',
            tope: '80.00',
        });
        fila().querySelector('.tope').value = '';
        fila().querySelector('.row-btn').click();
        await esperar();
        expect(store.getTypes().find((t) => t.codigo === 'AUT').tope).toBeNull();
    });

    it('rechaza un tope de cero', async () => {
        const fila = pantalla.shadowRoot.querySelector('tr[data-codigo="AUT"]');
        fila.querySelector('.tope').value = '0';
        fila.querySelector('.row-btn').click();
        await esperar();
        expect($('billingMsg').className).toContain('msg-error');
        expect(store.getTypes().find((t) => t.codigo === 'AUT').tope ?? null).toBeNull();
    });

    it('al guardar una fila no se pierde lo escrito en las demas', async () => {
        const fila = (codigo) => pantalla.shadowRoot.querySelector(`tr[data-codigo="${codigo}"]`);
        fila('MOT').querySelector('.tarifa').value = '7';
        $('gracia').value = '20';
        fila('AUT').querySelector('.tarifa').value = '12';
        fila('AUT').querySelector('.row-btn').click();
        await esperar();
        expect(store.getTypes().find((t) => t.codigo === 'AUT').tarifa).toBe('12.00');
        expect(store.getTypes().find((t) => t.codigo === 'MOT').tarifa).not.toBe('7.00');
        expect(fila('MOT').querySelector('.tarifa').value).toBe('7');
        expect($('gracia').value).toBe('20');
        expect(fila('AUT').querySelector('.tarifa').value).toBe('12.00');
    });

    it('al guardar las reglas no se pierden las tarifas escritas', async () => {
        const fila = pantalla.shadowRoot.querySelector('tr[data-codigo="MOT"]');
        fila.querySelector('.tope').value = '30';
        $('cargo').value = '10';
        $('saveRules').click();
        await esperar();
        expect(store.getReglas().cargo).toBe('10.00');
        expect(pantalla.shadowRoot.querySelector('tr[data-codigo="MOT"] .tope').value).toBe('30');
        expect($('cargo').value).toBe('10.00');
    });

    it('valida los montos', () => {
        expect(montoValido('15')).toBe(true);
        expect(montoValido('12.50')).toBe(true);
        expect(montoValido('1.234')).toBe(false);
        expect(montoValido('-1')).toBe(false);
        expect(montoValido('')).toBe(false);
        expect(montoValido('1e3')).toBe(false);
    });
});

describe('salida con boleto perdido (demo)', () => {
    let formulario;

    beforeEach(async () => {
        localStorage.clear();
        sessionStorage.clear();
        activarDemo();
        store.init();
        formulario = document.createElement('entry-form');
        document.body.appendChild(formulario);
    });

    afterEach(() => {
        formulario.remove();
        sessionStorage.clear();
    });

    const abrir = async () => {
        const servicio = await store.registrarIngreso({
            placa: 'P-123ABC',
            tipo: 'Automóvil',
            slot: 1,
        });
        formulario.editMode = servicio;
        return formulario.shadowRoot;
    };

    it('sin cargo configurado no muestra la casilla', async () => {
        const raiz = await abrir();
        expect(raiz.getElementById('lostTicket')).toBeNull();
        expect(raiz.getElementById('priceTag').textContent).toContain('Q15.00');
    });

    it('muestra la estancia en horas y minutos', async () => {
        const raiz = await abrir();
        expect(raiz.getElementById('priceTag').textContent).toMatch(/\([01] min\)/);
        const servicio = store.getActiveServices()[0];
        formulario.editMode = {
            ...servicio,
            entrada: new Date(Date.now() - 70 * 60 * 1000).toISOString(),
        };
        expect(raiz.getElementById('priceTag').textContent).toContain('(1 h 10 min)');
    });

    it('al abrir la salida usa las reglas vigentes sin borrar lo escrito', async () => {
        const raiz = await abrir();
        expect(raiz.getElementById('lostTicket')).toBeNull();
        raiz.getElementById('placaLetters').value = 'XYZ';
        // Otro administrador agrega un cargo mientras el formulario esta abierto.
        localStorage.setItem(
            'cp_demo_reglas',
            JSON.stringify({ gracia: 0, fraccion: 60, cargo: '40.00' }),
        );
        formulario.renderCobro();
        expect(raiz.getElementById('lostTicket')).not.toBeNull();
        expect(raiz.getElementById('placaLetters').value).toBe('XYZ');
        // Si el cargo desaparece, la casilla marcada deja de contar.
        raiz.getElementById('lostTicket').checked = true;
        raiz.getElementById('lostTicket').onchange();
        localStorage.setItem(
            'cp_demo_reglas',
            JSON.stringify({ gracia: 0, fraccion: 60, cargo: '0' }),
        );
        formulario.renderCobro();
        expect(raiz.getElementById('lostTicket')).toBeNull();
        expect(raiz.getElementById('priceTag').textContent).toContain('Q15.00');
    });

    it('con cargo, la casilla suma el cargo y la salida lo cobra', async () => {
        await store.guardarReglas({ gracia: 0, fraccion: 60, cargo: '50' });
        const raiz = await abrir();
        const casilla = raiz.getElementById('lostTicket');
        casilla.checked = true;
        casilla.onchange();
        expect(raiz.getElementById('priceTag').textContent).toContain('Q65.00');
        raiz.getElementById('exitBtn').click();
        await esperar();
        expect(store.getFinishedServices()[0]).toMatchObject({
            total: '65.00',
            boletoPerdido: true,
        });
    });
});
