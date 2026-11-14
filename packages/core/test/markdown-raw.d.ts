// Os testes leem os textos legais do painel como texto puro (o Vitest entende "?raw").
declare module '*.md?raw' {
  const texto: string;
  export default texto;
}
