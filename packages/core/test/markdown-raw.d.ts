// Os testes leem os textos legais do painel e a migration do aceite como texto puro (o Vitest entende "?raw").
declare module '*.sql?raw' {
  const texto: string;
  export default texto;
}
declare module '*.md?raw' {
  const texto: string;
  export default texto;
}
