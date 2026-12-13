import { translations, getLang } from '../i18n.js';
import { store } from '../store.js';
import {
    buildPlate,
    getPrefix,
    parsePlate,
    sanitizeDigits,
    sanitizeLetters,
    validatePlate,
} from '../plate.js';
import { TOTAL_SLOTS } from '../config.js';
import { htmlRecibo, htmlTicketEntrada, impresora } from '../ticket.js';

const PLATE_ERROR_KEYS = {
    incomplete: 'form_error_incomplete',
    numbers: 'form_error_numbers',
    letters: 'form_error_letters',
};

// Duracion de la estancia, sin redondear a horas: con fracciones, las horas confunden.
const textoEstancia = (t, minutos) =>
    minutos < 60
        ? t.stay_minutes.replace('{min}', minutos)
        : t.stay_hours.replace('{h}', Math.floor(minutos / 60)).replace('{min}', minutos % 60);

export class EntryForm extends HTMLElement {
    constructor() {
        super();
        this.attachShadow({ mode: 'open' });
        this._mode = 'insert';
    }

    set editMode(s) {
        this._mode = 'edit';
        this._selected = s;
        this._boletoPerdido = false;
        this._ultimo = null;
        this.render();
        // Un administrador pudo cambiar las reglas desde otro equipo: se cotiza con las
        // vigentes sin tocar lo que el operador ya escribio en el formulario.
        store.refrescarCobro().then(() => {
            if (this._selected === s) this.renderCobro();
        });
    }

    // Lo que se cobraria si sale ahora. El total definitivo lo calcula el servidor.
    textoCobro(t) {
        const charge = store.cotizar(this._selected, this._boletoPerdido);
        if (!charge) return t.billing_rate_missing;
        const extra = this._boletoPerdido ? ` ${t.billing_lost_included}` : '';
        return `${t.edit_total_charge} Q${charge.total} (${textoEstancia(t, charge.minutes)})${extra}`;
    }

    htmlCobro(t) {
        const { cargo } = store.getReglas();
        // Si el cargo ya no existe, no se puede seguir marcando el boleto como perdido.
        if (!(Number(cargo) > 0)) this._boletoPerdido = false;
        const lostHTML =
            Number(cargo) > 0
                ? `
                <label class="lost-ticket">
                    <input type="checkbox" id="lostTicket" ${this._boletoPerdido ? 'checked' : ''}>
                    ${t.billing_lost_ticket.replace('{monto}', `Q${cargo}`)}
                </label>`
                : '';
        return `${lostHTML}
                <div class="price-tag" id="priceTag">
                    ${this.textoCobro(t)}
                </div>`;
    }

    // Vuelve a dibujar solo la parte del cobro.
    renderCobro() {
        const caja = this.shadowRoot.getElementById('billBox');
        if (!caja) return;
        const t = translations[getLang()] || translations['es'];
        caja.innerHTML = this.htmlCobro(t);
        this.bindLostTicket(t);
    }

    bindLostTicket(t) {
        const lostTicket = this.shadowRoot.getElementById('lostTicket');
        if (lostTicket)
            lostTicket.onchange = () => {
                this._boletoPerdido = lostTicket.checked;
                this.shadowRoot.getElementById('priceTag').textContent = this.textoCobro(t);
            };
    }

    connectedCallback() {
        this.render();
    }

    // Despues de un ingreso o una salida, ofrece imprimir el ticket o el recibo.
    mostrarImpresion(tipo, servicio) {
        this._ultimo = { tipo, servicio };
        const t = translations[getLang()] || translations['es'];
        const caja = this.shadowRoot.getElementById('printBar');
        if (!caja) return;
        const texto =
            tipo === 'ticket'
                ? t.print_entry_done.replace('{placa}', servicio.placa)
                : t.print_exit_done
                      .replace('{placa}', servicio.placa)
                      .replace('{total}', `Q${Number(servicio.total || 0).toFixed(2)}`);
        caja.innerHTML = `
            <span class="print-text"></span>
            <button type="button" id="printBtn">${tipo === 'ticket' ? t.print_ticket : t.print_receipt}</button>
            <button type="button" id="printClose" class="print-close" aria-label="${t.print_close}">×</button>`;
        caja.querySelector('.print-text').textContent = texto;
        caja.hidden = false;
        this.shadowRoot.getElementById('printBtn').onclick = () => this.imprimirUltimo();
        this.shadowRoot.getElementById('printClose').onclick = () => {
            this._ultimo = null;
            caja.hidden = true;
        };
    }

    imprimirUltimo() {
        if (!this._ultimo) return;
        const t = translations[getLang()] || translations['es'];
        const { tipo, servicio } = this._ultimo;
        impresora.imprimir(
            tipo === 'ticket'
                ? htmlTicketEntrada(servicio, t, getLang(), store.getReglas().cargo)
                : htmlRecibo(servicio, t, getLang()),
        );
    }

    // Mostrar mensaje de error inline
    showError(msg) {
        const errorBox = this.shadowRoot.getElementById('errorMsg');
        if (errorBox) {
            errorBox.textContent = msg;
            errorBox.style.display = 'block';
            setTimeout(() => {
                errorBox.style.display = 'none';
            }, 4000);
        }
    }

    render() {
        const t = translations[getLang()] || translations['es'];
        const isEdit = this._mode === 'edit';
        let billHTML = '';
        const currentTipo = isEdit ? this._selected.tipo : 'Automóvil';
        const prefix = getPrefix(currentTipo);

        let parsedNums = '';
        let parsedLetters = '';
        if (isEdit) {
            const parsed = parsePlate(this._selected.placa);
            parsedNums = parsed.nums;
            parsedLetters = parsed.letters;

            billHTML = `<div id="billBox">${this.htmlCobro(t)}</div>`;
        }

        this.shadowRoot.innerHTML = `
            <link rel="stylesheet" href="css/entry-form.css">
            <div class="form-container">
                <h3>${isEdit ? t.edit_title : t.form_title}</h3>

                <!-- Mensaje de error inline -->
                <div id="errorMsg" class="error-msg" style="display:none;"></div>
                <div id="printBar" class="print-bar" role="status" hidden></div>
                
                <label>${t.form_type}</label>
                <select id="tipo">
                    <option value="Automóvil" ${currentTipo === 'Automóvil' ? 'selected' : ''}>${t.type_automovil}</option>
                    <option value="Moto" ${currentTipo === 'Moto' ? 'selected' : ''}>${t.type_moto}</option>
                    <option value="Camioneta" ${currentTipo === 'Camioneta' ? 'selected' : ''}>${t.type_camioneta}</option>
                    <option value="Bicicleta" ${currentTipo === 'Bicicleta' ? 'selected' : ''}>${t.type_bicicleta}</option>
                    <option value="Scooter" ${currentTipo === 'Scooter' ? 'selected' : ''}>${t.type_scooter}</option>
                </select>

                <label>${t.form_plate}</label>
                <div class="placa-group">
                    <span class="placa-prefix" id="prefixLabel">${prefix}</span>
                    <span class="placa-sep">-</span>
                    <input type="text" id="placaNums" placeholder="123" maxlength="3" 
                           value="${parsedNums}" class="placa-input placa-nums"
                           inputmode="numeric">
                    <input type="text" id="placaLetters" placeholder="ABC" maxlength="3" 
                           value="${parsedLetters}" class="placa-input placa-letters">
                </div>
                <span class="hint">${t.form_hint}</span>

                ${!isEdit ? `<label>${t.form_slot}</label><input type="number" id="slot" min="1" max="${TOTAL_SLOTS}">` : ''}
                
                ${billHTML}

                <button id="mainBtn">${isEdit ? t.btn_update : t.form_btn}</button>
                
                ${
                    isEdit
                        ? `
                    <button id="exitBtn" style="background:#ff4d4d; color:white; border:none; padding:10px; border-radius:8px; width:100%; margin-top:10px; cursor:pointer; font-weight:bold;">
                        ${t.btn_exit}
                    </button>
                    <button id="reprintBtn" type="button" class="reprint-btn">${t.reprint_ticket}</button>
                    <button id="cancelBtn" style="background:transparent; color:#b0a0ca; border:none; width:100%; margin-top:5px; cursor:pointer;">
                        ${t.btn_cancel}
                    </button>`
                        : ''
                }
            </div>`;

        this.setupEvents(isEdit);
    }

    setupEvents(isEdit) {
        const t = translations[getLang()] || translations['es'];
        const tipoSelect = this.shadowRoot.getElementById('tipo');
        const prefixLabel = this.shadowRoot.getElementById('prefixLabel');
        const numsInput = this.shadowRoot.getElementById('placaNums');
        const lettersInput = this.shadowRoot.getElementById('placaLetters');

        // Cambiar prefijo cuando cambia el tipo de vehículo
        tipoSelect.onchange = () => {
            prefixLabel.textContent = getPrefix(tipoSelect.value);
        };

        // Validar: solo números (sin caracteres especiales)
        numsInput.oninput = () => {
            numsInput.value = sanitizeDigits(numsInput.value);
            if (numsInput.value.length === 3) lettersInput.focus();
        };

        // Validar: solo letras (sin caracteres especiales)
        lettersInput.oninput = () => {
            lettersInput.value = sanitizeLetters(lettersInput.value);
        };

        // Bloquear pegar caracteres especiales
        numsInput.onpaste = (e) => {
            const text = (e.clipboardData || window.clipboardData).getData('text');
            if (/[^0-9]/.test(text)) {
                e.preventDefault();
                this.showError(t.form_error_numbers);
            }
        };
        lettersInput.onpaste = (e) => {
            const text = (e.clipboardData || window.clipboardData).getData('text');
            if (/[^A-Za-z]/.test(text)) {
                e.preventDefault();
                this.showError(t.form_error_letters);
            }
        };

        const mainBtn = this.shadowRoot.getElementById('mainBtn');
        const exitBtn = this.shadowRoot.getElementById('exitBtn');

        // Ejecuta una accion del store mostrando el error de la API si falla.
        const ejecutar = async (accion, despues) => {
            const botones = [mainBtn, exitBtn].filter(Boolean);
            botones.forEach((boton) => (boton.disabled = true));
            try {
                const resultado = await accion();
                if (resultado !== false) {
                    this.clear();
                    if (despues) despues(resultado);
                    return;
                }
                botones.forEach((boton) => (boton.disabled = false));
            } catch (error) {
                this.showError(error?.message || t.api_error_generic);
                botones.forEach((boton) => (boton.disabled = false));
            }
        };

        // Botón principal (registrar / actualizar)
        mainBtn.onclick = () => {
            const tipo = tipoSelect.value;
            const nums = numsInput.value;
            const letters = lettersInput.value.toUpperCase();

            // Validaciones con mensajes de error inline
            const plateError = validatePlate(nums, letters);
            if (plateError) return this.showError(t[PLATE_ERROR_KEYS[plateError]]);

            const placa = buildPlate(tipo, nums, letters);

            // Obtener servicios activos para validar duplicados (el servidor vuelve a validar)
            const activos = store.getActiveServices();

            if (isEdit) {
                // Al actualizar, verificar que la nueva placa no esté en uso por OTRO vehículo
                const placaDuplicada = activos.find(
                    (s) => s.placa === placa && s.id !== this._selected.id,
                );
                if (placaDuplicada) {
                    return this.showError(
                        t.form_error_plate_duplicate
                            .replace('{slot}', placaDuplicada.slot)
                            .replace('{placa}', placa),
                    );
                }

                return ejecutar(() => store.editarServicio(this._selected, { placa, tipo }));
            }

            const slot = parseInt(this.shadowRoot.getElementById('slot').value);

            if (!slot || slot < 1 || slot > TOTAL_SLOTS) {
                return this.showError(t.form_error_slot_invalid.replace('{max}', TOTAL_SLOTS));
            }

            // Verificar si el slot ya está ocupado
            const slotOcupado = activos.find((s) => parseInt(s.slot) === slot);
            if (slotOcupado) {
                return this.showError(
                    t.form_error_slot_occupied
                        .replace('{slot}', slot)
                        .replace('{placa}', slotOcupado.placa),
                );
            }

            // Verificar si la placa ya existe activa
            const placaExiste = activos.find((s) => s.placa === placa);
            if (placaExiste) {
                return this.showError(
                    t.form_error_plate_duplicate
                        .replace('{slot}', placaExiste.slot)
                        .replace('{placa}', placa),
                );
            }

            return ejecutar(
                () => store.registrarIngreso({ placa, tipo, slot }),
                (servicio) => this.mostrarImpresion('ticket', servicio),
            );
        };

        // Botón cancelar
        const cancelBtn = this.shadowRoot.getElementById('cancelBtn');
        if (cancelBtn) cancelBtn.onclick = () => this.clear();

        this.bindLostTicket(t);

        // Botón dar salida: el cobro definitivo lo calcula el servidor
        if (exitBtn)
            exitBtn.onclick = () =>
                ejecutar(
                    async () => {
                        const finalizado = await store.darSalida(this._selected, {
                            boletoPerdido: Boolean(this._boletoPerdido),
                        });
                        if (!finalizado) {
                            this.showError(t.billing_rate_missing);
                            return false;
                        }
                        return finalizado;
                    },
                    (finalizado) => this.mostrarImpresion('recibo', finalizado),
                );

        const reprintBtn = this.shadowRoot.getElementById('reprintBtn');
        if (reprintBtn)
            reprintBtn.onclick = () =>
                impresora.imprimir(
                    htmlTicketEntrada(this._selected, t, getLang(), store.getReglas().cargo),
                );
    }

    clear() {
        this._mode = 'insert';
        this._selected = null;
        this._boletoPerdido = false;
        this._ultimo = null;
        this.render();
    }
}

if (!customElements.get('entry-form')) {
    customElements.define('entry-form', EntryForm);
}
