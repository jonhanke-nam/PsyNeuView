// The Plotly bundle react-plotly.js already loads (#615): the charts' export
// menu draws PNG and SVG with its toImage, so no second copy is shipped.
declare module "plotly.js/dist/plotly" {
  export * from "plotly.js";
}
