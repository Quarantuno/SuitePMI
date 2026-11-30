import { UnprocessableEntityException } from '@nestjs/common';

export function verificaTestiPdf(...testi: (string | null | undefined)[]): void {
  let caratteri = 0;
  let righe = 0;
  for (const testo of testi) {
    if (!testo) continue;
    caratteri += testo.length;
    if (caratteri > 50_000) break;
    righe += testo.split(/[\n\r\u2028\u2029]/).length;
    if (righe > 1_200) break;
  }
  if (caratteri > 50_000 || righe > 1_200) {
    throw new UnprocessableEntityException('Il documento contiene troppo testo per generare il PDF');
  }
}
