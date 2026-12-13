import { escapeHTML } from './utils.js';

// Nombre que encabeza el ticket y el recibo.
export const NOMBRE_NEGOCIO = 'SlotSpot MJ';

const localeDe = (lang) => (lang === 'en' ? 'en-US' : 'es-GT');

const fechaHora = (iso, lang) => {
    if (!iso) return '--';
    return new Date(iso).toLocaleString(localeDe(lang), {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
    });
};

// Minutos iniciados entre entrada y salida, como los cobra el servidor.
export const minutosEntre = (entrada, salida) => {
    if (!entrada || !salida) return 0;
    const ms = new Date(salida) - new Date(entrada);
    return Math.max(0, Math.ceil(ms / 60000));
};

export const textoDuracion = (minutos) => {
    const horas = Math.floor(minutos / 60);
    const resto = minutos % 60;
    return horas > 0 ? `${horas} h ${resto} min` : `${resto} min`;
};

const monto = (valor) => `Q${Number(valor || 0).toFixed(2)}`;

// Documento para una impresora de tickets de 80 mm; tambien se ve bien en carta.
const documento = (titulo, cuerpo) => `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${escapeHTML(titulo)}</title>
<style>
    @page { size: 80mm auto; margin: 4mm; }
    body { font-family: 'Courier New', monospace; font-size: 12px; color: #000; width: 72mm; margin: 0 auto; }
    h1 { font-size: 16px; text-align: center; margin: 0 0 2px; }
    h2 { font-size: 13px; text-align: center; margin: 0 0 8px; font-weight: normal; }
    .numero { font-size: 22px; font-weight: bold; text-align: center; margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; }
    td { padding: 2px 0; vertical-align: top; }
    td:last-child { text-align: right; }
    .total td { font-size: 15px; font-weight: bold; border-top: 1px dashed #000; padding-top: 6px; }
    .nota { text-align: center; margin-top: 10px; font-size: 11px; }
</style>
</head>
<body>
${cuerpo}
</body>
</html>`;

const fila = (etiqueta, valor) =>
    `<tr><td>${escapeHTML(etiqueta)}</td><td>${escapeHTML(valor)}</td></tr>`;

// servicio: { id, placa, tipo, slot, entrada }. cargo: cargo por boleto perdido vigente.
export const htmlTicketEntrada = (servicio, t, lang, cargo = 0) => {
    const aviso =
        Number(cargo) > 0
            ? `<p class="nota">${escapeHTML(t.ticket_keep_charge.replace('{monto}', monto(cargo)))}</p>`
            : `<p class="nota">${escapeHTML(t.ticket_keep)}</p>`;
    return documento(
        `${t.ticket_title} ${servicio.id}`,
        `<h1>${escapeHTML(NOMBRE_NEGOCIO)}</h1>
<h2>${escapeHTML(t.ticket_title)}</h2>
<div class="numero">N.° ${escapeHTML(servicio.id)}</div>
<table>
${fila(t.report_plate, servicio.placa)}
${fila(t.report_vehicle, servicio.tipo)}
${fila(t.ticket_slot, servicio.slot ?? '--')}
${fila(t.report_entry, fechaHora(servicio.entrada, lang))}
</table>
${aviso}`,
    );
};

// servicio finalizado: { id, placa, tipo, entrada, salida, total, cargo }.
export const htmlRecibo = (servicio, t, lang) => {
    const cargo = Number(servicio.cargo || 0);
    const lineaCargo = cargo > 0 ? fila(t.receipt_lost_ticket, monto(cargo)) : '';
    return documento(
        `${t.receipt_title} ${servicio.id}`,
        `<h1>${escapeHTML(NOMBRE_NEGOCIO)}</h1>
<h2>${escapeHTML(t.receipt_title)}</h2>
<div class="numero">N.° ${escapeHTML(servicio.id)}</div>
<table>
${fila(t.report_plate, servicio.placa)}
${fila(t.report_vehicle, servicio.tipo)}
${fila(t.report_entry, fechaHora(servicio.entrada, lang))}
${fila(t.report_exit, fechaHora(servicio.salida, lang))}
${fila(t.report_duration, textoDuracion(minutosEntre(servicio.entrada, servicio.salida)))}
${lineaCargo}
<tr class="total"><td>${escapeHTML(t.report_total)}</td><td>${escapeHTML(monto(servicio.total))}</td></tr>
</table>
<p class="nota">${escapeHTML(t.receipt_not_invoice)}</p>
<p class="nota">${escapeHTML(t.receipt_thanks)}</p>`,
    );
};

// Imprime en un marco oculto para no abrir ventanas que el navegador pueda bloquear.
// Es un objeto para que las pruebas puedan reemplazar imprimir.
export const impresora = {
    imprimir(html) {
        const marco = document.createElement('iframe');
        marco.setAttribute('aria-hidden', 'true');
        marco.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0;';
        document.body.appendChild(marco);
        const doc = marco.contentDocument;
        doc.open();
        doc.write(html);
        doc.close();
        const ventana = marco.contentWindow;
        const quitar = () => setTimeout(() => marco.remove(), 1000);
        ventana.addEventListener('afterprint', quitar, { once: true });
        ventana.focus();
        ventana.print();
        // Algunos navegadores no avisan afterprint; el marco se quita igual.
        setTimeout(() => marco.remove(), 60000);
        return marco;
    },
};
