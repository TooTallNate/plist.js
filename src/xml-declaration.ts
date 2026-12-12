export function validateXmlEncoding(xml: string): void {
  const declaration = /^\uFEFF?<\?xml\s+([^?]*)\?>/.exec(xml);
  const encoding = declaration?.[1].match(/\bencoding\s*=\s*(["'])([^"']+)\1/)?.[2];
  if (encoding && !/^utf-32(?:le|be)?$/i.test(encoding)) {
    new TextDecoder(encoding);
  }
}
