# Escritorio Contable

Aplicación de escritorio (Electron + Puppeteer) que automatiza tareas puntuales que hace una operaria de un estudio contable en **ARCA (ex AFIP)** y **ATM Mendoza**: entra con la clave de cada cliente, hace el trámite y deja el resultado en PDF o Excel.

## Qué resuelve

### Clientes y autenticación
- Alta y edición de clientes.
- Validación de la clave fiscal.
- Agrupamiento de clientes.

### Automatizaciones ARCA / AFIP
- **Generar VEP** de autónomos y monotributo.
- **Facturar**: factura común, tipificada (con NC/ND asociadas) y desde Excel.
- **Facturar Mercado Pago**: lee el resumen mensual de Mercado Pago, extrae la información, agrupa los totales y, si el usuario aprueba, emite todas las facturas.
- **Consulta de comprobantes** emitidos por rango de fechas.
- **Cuenta Tributaria**: consulta SCT y VEP.
- **Planes de Pago**: detalle, PDF oficial y Excel, vigentes y no vigentes.
- **Declaración Jurada**: carga desde Excel en Mis Aplicaciones Web.
- **DDJJ pendientes** y **DDJJ descargas** (PDF y acuse de las presentadas).
- **Datos registrales**: PDF del Sistema Registral por cliente.
- **Portal IVA**: importa Ventas y Compras de ARCA al Libro IVA y arma el Excel.

### Automatizaciones ATM Mendoza
- **Constancias**: cumplimiento fiscal, deuda e inscripción IIBB.
- **Planes de Pago**, **Tasa Cero**, **Retenciones** y **Apremios**.
- Todo en lote: se eligen varios clientes y el programa los recorre uno por uno.

### Herramientas de escritorio
- **Tablas PDF**: extrae a Excel las tablas de algunos formatos de PDF.
- **Plantillas Excel**: ordena planillas recurrentes (por ejemplo, totales diarios de ventas).

### Historial
- Bitácora de todo lo que se ejecutó: servicio, cliente, fecha y resultado (éxito, error, parcial).

## Manual de usuario

Paso a paso para usar el programa, con Tutoriales y Tips para sacarle el máximo provecho.

[Manual de Escritorio Contable](https://luis-alberto-espinoza.github.io/manual-escritorio-contable/)

## Cómo correrlo

```bash
pnpm install
pnpm start        # desarrollo
pnpm build        # genera el zip para Windows
```

La versión lista para usar se baja de [Releases](https://github.com/Luis-Alberto-Espinoza/electron_puppeteer-arca/releases/latest). Los datos quedan al lado del ejecutable, en `gestor_afip_atm_datos\`.

## La historia

Cada servicio empezó como el desafío de automatizar una tarea concreta del día a día de una operaria contable, y así se fueron sumando de a uno.

## Agradecimientos

Un enorme agradecimiento a **Natalia Ramos** (Contadora Pública Nacional, Mat. 9557), que me brindó la posibilidad de realizar este proyecto. Nada de esto hubiera sido posible sin su tiempo y su apoyo. Gracias. ❤️

Y a **Claude**, de Anthropic, que desde hace poco es mi maestro, guía y compañero de trabajo. Su ayuda fue incalculable para diseñar, ordenar el código, y avanzar mucho más rápido de lo que hubiera sido posible solo.

## Licencia

GPL-3.0-or-later — Luis Alberto Espinoza.
