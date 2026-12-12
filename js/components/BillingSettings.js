import { FRACCIONES, GRACIA_MAXIMA, calculateCharge } from '../billing.js';
import { translations, getLang } from '../i18n.js';
import { store } from '../store.js';
import { escapeHTML } from '../utils.js';

const MONTO = /^\d{1,5}(\.\d{1,2})?$/;

export const montoValido = (texto) => MONTO.test(String(texto).trim());

// Ejemplo que se muestra con las reglas del formulario: un automovil 1 h 10 min.
const EJEMPLO_MINUTOS = 70;

export class BillingSettings extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: 'open' });
    }

    connectedCallback() {
        this.render();
        // Trae las reglas y tarifas vigentes por si otro administrador las cambio. Si nadie
        // ha escrito todavia, se vuelve a dibujar con lo nuevo.
        store.refrescarCobro().then(() => {
            if (this.isConnected && !this._editado) this.render();
        });
    }

    // Lo que hay escrito en el formulario, para no perderlo al volver a dibujar.
    capturar() {
        if (!this.shadowRoot.getElementById('gracia')) return null;
        const filas = {};
        this.shadowRoot.querySelectorAll('tbody tr').forEach((fila) => {
            filas[fila.dataset.codigo] = {
                tarifa: fila.querySelector('.tarifa').value,
                tope: fila.querySelector('.tope').value,
            };
        });
        return { reglas: this.leerReglas(), filas };
    }

    // Devuelve lo escrito a todo menos a la parte recien guardada.
    restaurar(capturado, guardado) {
        if (!capturado) return;
        const $ = (id) => this.shadowRoot.getElementById(id);
        if (guardado !== 'reglas') {
            $('gracia').value = capturado.reglas.gracia;
            $('fraccion').value = capturado.reglas.fraccion;
            $('cargo').value = capturado.reglas.cargo;
        }
        this.shadowRoot.querySelectorAll('tbody tr').forEach((fila) => {
            const escrito = capturado.filas[fila.dataset.codigo];
            if (!escrito || fila.dataset.codigo === guardado) return;
            fila.querySelector('.tarifa').value = escrito.tarifa;
            fila.querySelector('.tope').value = escrito.tope;
        });
    }

    showMsg(msg, isError = false) {
        const el = this.shadowRoot.getElementById('billingMsg');
        if (!el) return;
        el.textContent = msg;
        el.className = isError ? 'msg msg-error' : 'msg msg-success';
        el.hidden = false;
        clearTimeout(this._msgTimer);
        this._msgTimer = setTimeout(() => (el.hidden = true), 4000);
    }

    render() {
        const t = translations[getLang()] || translations['es'];

        if (!store.puedeEditarCobro()) {
            this.shadowRoot.innerHTML = `
                <link rel="stylesheet" href="css/billing.css">
                <div class="billing-panel"><p class="msg msg-error">${t.billing_admin_only}</p></div>`;
            return;
        }

        const reglas = store.getReglas();
        const tipos = store.getTypes();
        const filas = tipos
            .map(
                (tipo) => `
                <tr data-codigo="${escapeHTML(tipo.codigo)}">
                    <td>${escapeHTML(tipo.nombre)}</td>
                    <td><input class="tarifa" inputmode="decimal" aria-label="${t.billing_rate} ${escapeHTML(tipo.nombre)}" value="${escapeHTML(tipo.tarifa ?? '')}"></td>
                    <td><input class="tope" inputmode="decimal" aria-label="${t.billing_cap} ${escapeHTML(tipo.nombre)}" placeholder="${t.billing_no_cap}" value="${escapeHTML(tipo.tope ?? '')}"></td>
                    <td><button class="row-btn" type="button">${t.billing_save}</button></td>
                </tr>`,
            )
            .join('');

        this.shadowRoot.innerHTML = `
            <link rel="stylesheet" href="css/billing.css">
            <div class="billing-panel">
                <h2>${t.billing_title}</h2>
                <p class="intro">${t.billing_intro}</p>
                <p id="billingMsg" class="msg" hidden></p>

                <section class="settings-section">
                    <h3>${t.billing_rules}</h3>
                    <div class="rules-grid">
                        <label>${t.billing_grace}
                            <input type="number" id="gracia" min="0" max="${GRACIA_MAXIMA}" step="1" value="${reglas.gracia}">
                            <span class="hint">${t.billing_grace_hint}</span>
                        </label>
                        <label>${t.billing_fraction}
                            <select id="fraccion">
                                ${FRACCIONES.map(
                                    (f) =>
                                        `<option value="${f}" ${f === reglas.fraccion ? 'selected' : ''}>${t.billing_fraction_option.replace('{min}', f)}</option>`,
                                ).join('')}
                            </select>
                            <span class="hint">${t.billing_fraction_hint}</span>
                        </label>
                        <label>${t.billing_lost_fee}
                            <input id="cargo" inputmode="decimal" value="${reglas.cargo}">
                            <span class="hint">${t.billing_lost_fee_hint}</span>
                        </label>
                    </div>
                    <p class="example" id="ejemplo"></p>
                    <button id="saveRules" class="save-btn" type="button">${t.billing_save_rules}</button>
                </section>

                <section class="settings-section">
                    <h3>${t.billing_rates}</h3>
                    <p class="hint">${t.billing_cap_hint}</p>
                    <div class="table-wrap">
                        <table>
                            <thead>
                                <tr>
                                    <th>${t.billing_type}</th>
                                    <th>${t.billing_rate}</th>
                                    <th>${t.billing_cap}</th>
                                    <th></th>
                                </tr>
                            </thead>
                            <tbody>${filas}</tbody>
                        </table>
                    </div>
                </section>
            </div>`;

        this.setupEvents(t);
        this.actualizarEjemplo(t);
    }

    leerReglas() {
        const $ = (id) => this.shadowRoot.getElementById(id);
        return {
            gracia: $('gracia').value,
            fraccion: $('fraccion').value,
            cargo: $('cargo').value,
        };
    }

    actualizarEjemplo(t) {
        const ejemplo = this.shadowRoot.getElementById('ejemplo');
        const tipos = store.getTypes();
        const auto = tipos.find((tipo) => tipo.codigo === 'AUT') ?? tipos[0];
        if (!ejemplo || !auto) return;
        const salida = new Date(2026, 0, 1, 12, 0, 0);
        const entrada = new Date(salida.getTime() - EJEMPLO_MINUTOS * 60 * 1000);
        const cobro = calculateCharge(entrada, salida, auto.nombre, tipos, this.leerReglas());
        ejemplo.textContent = cobro
            ? t.billing_example
                  .replace('{tipo}', auto.nombre)
                  .replace('{min}', EJEMPLO_MINUTOS)
                  .replace('{total}', `Q${cobro.total}`)
            : '';
    }

    setupEvents(t) {
        const $ = (id) => this.shadowRoot.getElementById(id);
        ['gracia', 'fraccion', 'cargo'].forEach((id) => {
            $(id).oninput = () => {
                this._editado = true;
                this.actualizarEjemplo(t);
            };
        });
        this.shadowRoot.querySelectorAll('tbody input').forEach((input) => {
            input.oninput = () => (this._editado = true);
        });

        $('saveRules').onclick = async () => {
            const { gracia, fraccion, cargo } = this.leerReglas();
            const graciaNum = Number(gracia);
            if (!Number.isInteger(graciaNum) || graciaNum < 0 || graciaNum > GRACIA_MAXIMA) {
                return this.showMsg(t.billing_error_grace.replace('{max}', GRACIA_MAXIMA), true);
            }
            if (!montoValido(cargo)) return this.showMsg(t.billing_error_amount, true);
            await this.guardar($('saveRules'), t, 'reglas', () =>
                store.guardarReglas({ gracia: graciaNum, fraccion: Number(fraccion), cargo }),
            );
        };

        this.shadowRoot.querySelectorAll('tbody tr').forEach((fila) => {
            const boton = fila.querySelector('.row-btn');
            boton.onclick = async () => {
                const tarifa = fila.querySelector('.tarifa').value.trim();
                const tope = fila.querySelector('.tope').value.trim();
                if (!montoValido(tarifa) || (tope !== '' && !montoValido(tope))) {
                    return this.showMsg(t.billing_error_amount, true);
                }
                if (tope !== '' && !(Number(tope) > 0)) {
                    return this.showMsg(t.billing_error_cap, true);
                }
                await this.guardar(boton, t, fila.dataset.codigo, () =>
                    store.cambiarTarifa(fila.dataset.codigo, tarifa, tope === '' ? null : tope),
                );
            };
        });
    }

    async guardar(boton, t, parte, accion) {
        boton.disabled = true;
        try {
            await accion();
            const capturado = this.capturar();
            this.render();
            this.restaurar(capturado, parte);
            this.actualizarEjemplo(t);
            this.showMsg(t.billing_saved);
        } catch (error) {
            boton.disabled = false;
            this.showMsg(error?.message || t.api_error_generic, true);
        }
    }
}

if (!customElements.get('billing-settings')) {
    customElements.define('billing-settings', BillingSettings);
}
