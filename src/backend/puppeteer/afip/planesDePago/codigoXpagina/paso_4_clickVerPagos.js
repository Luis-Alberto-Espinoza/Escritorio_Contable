/**
 * PASO 4: Click en "Ver Pagos"
 *
 * En el detalle del plan, hace click en el botón "Ver Pagos"
 * para navegar a la página de pagos
 */

async function ejecutar(page) {
    console.log('  → Paso 4: Haciendo click en "Ver Pagos"...');

    // Esperar el botón
    await page.waitForSelector('#ContentPlaceHolder1_btnVerPagos', { timeout: 10000 });

    // Click con navegación
    await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 15000 }),
        page.click('#ContentPlaceHolder1_btnVerPagos')
    ]);

    console.log('  ✅ Página de detalle de pagos cargada.');
    return { success: true };
}

module.exports = { ejecutar };
