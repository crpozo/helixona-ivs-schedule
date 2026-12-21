// Starts the headless browser the eCW sync drives.
// In AWS Lambda: playwright-core + @sparticuz/chromium (installed by scripts/build.sh).
// On a computer: the regular `playwright` package.
export async function launchBrowser() {
  if (process.env.AWS_LAMBDA_FUNCTION_NAME) {
    const { chromium: pw } = await import('playwright-core');
    const { default: lambdaChromium } = await import('@sparticuz/chromium');
    return pw.launch({
      executablePath: await lambdaChromium.executablePath(),
      args: lambdaChromium.args,
      headless: true,
    });
  }
  const { chromium } = await import('playwright');
  return chromium.launch();
}
