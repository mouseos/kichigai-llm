const families = [
  {
    name: "kichigai-0.0045B",
    wasm: "./model/kichigai-0.0045B.wasm",
    formats: ["F32", "F16", "INT8", "INT4", "INT2"],
  },
];

export const defaultModel = "kichigai-0.0045B-INT8";

export const models = new Map(families.flatMap(family => family.formats.map(format => {
  const name = `${family.name}-${format}`;
  return [name, {
    wasm: family.wasm,
    weights: `./model/${name}.bin`,
    layout: format === "F32" ? null : `./model/${name}.json`,
  }];
})));
