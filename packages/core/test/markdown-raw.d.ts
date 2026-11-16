// Os testes leem os textos legais, a migration do aceite e fontes do painel como texto puro (o Vitest entende "?raw").
declare module '*.sql?raw' {
  const texto: string;
  export default texto;
}
declare module '*.md?raw' {
  const texto: string;
  export default texto;
}
// Fontes do painel lidas como texto, para conferir que o que saiu do produto não volta a ser prometido (escopo.test.ts).
declare module '*.ts?raw' {
  const texto: string;
  export default texto;
}
declare module '*.tsx?raw' {
  const texto: string;
  export default texto;
}
