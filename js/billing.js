// Calculo del cobro. Es el mismo que hace la base de datos (calcular_total), para que
// la demo y la vista previa coincidan con lo que cobra el servidor. En el modo normal
// el total definitivo siempre lo calcula el servidor.

const MS_PER_MINUTE = 60 * 1000;
const MINUTOS_DIA = 24 * 60;

export const FRACCIONES = [5, 10, 15, 20, 30, 60];
export const GRACIA_MAXIMA = 120;

// Sin gracia, por hora completa y sin cargo: el cobro de siempre.
export const REGLAS_INICIALES = Object.freeze({ gracia: 0, fraccion: 60, cargo: '0.00' });

// Cada minuto iniciado cuenta completo.
export const minutosIniciados = (entrada, salida = new Date()) => {
    const elapsed = new Date(salida) - new Date(entrada);
    if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
    return Math.ceil(elapsed / MS_PER_MINUTE);
};

export const horasDeEstancia = (minutos) => Math.max(1, Math.ceil(minutos / 60));

export const billableHours = (entrada, salida = new Date()) =>
    horasDeEstancia(minutosIniciados(entrada, salida));

const aNumero = (raw) => {
    if (raw === undefined || raw === null || String(raw).trim() === '') return null;
    const valor = Number(raw);
    return Number.isFinite(valor) && valor >= 0 ? valor : null;
};

const aCentavos = (valor) => Math.round(valor * 100);
const desdeCentavos = (centavos) => (centavos / 100).toFixed(2);

const buscarTipo = (tipo, types) => types.find((item) => item.nombre === tipo);

export const getRate = (tipo, types) => aNumero(buscarTipo(tipo, types)?.tarifa);

// Un tope de cero o menos no es valido (dejaria el tipo gratis), asi que cuenta como sin tope.
export const getTope = (tipo, types) => {
    const tope = aNumero(buscarTipo(tipo, types)?.tope);
    return tope !== null && tope > 0 ? tope : null;
};

export const normalizarReglas = (reglas = {}) => {
    const gracia = Number(reglas.gracia);
    const fraccion = Number(reglas.fraccion);
    const cargo = aNumero(reglas.cargo);
    return {
        gracia: Number.isInteger(gracia) && gracia >= 0 && gracia <= GRACIA_MAXIMA ? gracia : 0,
        fraccion: FRACCIONES.includes(fraccion) ? fraccion : 60,
        cargo: cargo === null ? '0.00' : cargo.toFixed(2),
    };
};

// Total en centavos. Recibe los montos en centavos para no arrastrar errores de coma
// flotante. tope es null cuando el tipo no tiene tope diario.
export const calcularTotalCentavos = ({ minutos, tarifa, gracia, fraccion, tope, cargo }) => {
    const conTope = tope !== null && tope !== undefined;
    let base = 0;
    if (!(gracia > 0 && minutos <= gracia)) {
        const dias = conTope ? Math.floor(minutos / MINUTOS_DIA) : 0;
        const resto = conTope ? minutos % MINUTOS_DIA : minutos;
        let cobroResto = 0;
        if (!(conTope && minutos >= MINUTOS_DIA && resto === 0)) {
            const bloques = Math.max(1, Math.ceil(resto / fraccion));
            cobroResto = Math.round((bloques * tarifa * fraccion) / 60);
            if (conTope) cobroResto = Math.min(cobroResto, tope);
        }
        // Un dia completo cuesta el tope, o 24 horas de tarifa si eso es menos.
        const costoDia = conTope ? Math.min(tope, 24 * tarifa) : 0;
        base = dias * costoDia + cobroResto;
    }
    return base + cargo;
};

// Devuelve null si el tipo no tiene una tarifa valida.
export const calculateCharge = (
    entrada,
    salida,
    tipo,
    types,
    reglas = REGLAS_INICIALES,
    boletoPerdido = false,
) => {
    const rate = getRate(tipo, types);
    if (rate === null) return null;
    const tope = getTope(tipo, types);
    const { gracia, fraccion, cargo } = normalizarReglas(reglas);
    const minutes = minutosIniciados(entrada, salida);
    const cargoCentavos = boletoPerdido ? aCentavos(Number(cargo)) : 0;
    const total = calcularTotalCentavos({
        minutos: minutes,
        tarifa: aCentavos(rate),
        gracia,
        fraccion,
        tope: tope === null ? null : aCentavos(tope),
        cargo: cargoCentavos,
    });
    return {
        hours: horasDeEstancia(minutes),
        minutes,
        rate,
        total: desdeCentavos(total),
        cargo: desdeCentavos(cargoCentavos),
    };
};
