// CSS files are bundled as text (see scripts/build-extension.mjs) and put into shadow roots.
declare module "*.css" {
  const text: string;
  export default text;
}
