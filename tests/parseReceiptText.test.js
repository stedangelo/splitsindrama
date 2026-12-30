import test from "node:test";
import assert from "node:assert/strict";
import { parsePastedReceipt } from "../src/parseReceiptText.js";

test("parses pasted Chilean receipt text, wrapped names, quantity and suggested tip", () => {
  const parsed = parsePastedReceipt(`2 x Coca Cola Zero
5.800
Catrina
6.900
Guacamole Tradicion
12.900
Carbonara
18.900
Spaguetti

Atun
14.900
Arroz con Choclo
4.900
Crema de Zapallo
9.900
Tiramisu
9.900
TOTAL
84.100
Propina sugerida 10%
8.410
Total con Propina
02.510`);

  assert.deepEqual(parsed.items, [
    { name: "Coca Cola Zero", qty: 2, price: 5800 },
    { name: "Catrina", qty: 1, price: 6900 },
    { name: "Guacamole Tradicion", qty: 1, price: 12900 },
    { name: "Carbonara", qty: 1, price: 18900 },
    { name: "Spaguetti Atun", qty: 1, price: 14900 },
    { name: "Arroz con Choclo", qty: 1, price: 4900 },
    { name: "Crema de Zapallo", qty: 1, price: 9900 },
    { name: "Tiramisu", qty: 1, price: 9900 },
  ]);
  assert.equal(parsed.tip, 10);
});

test("does not treat totals or a standalone tip as products", () => {
  const parsed = parsePastedReceipt("Papas fritas\n3.500\nTOTAL\n3.500\nPropina sugerida 10%\n350");
  assert.deepEqual(parsed.items, [{ name: "Papas fritas", qty: 1, price: 3500 }]);
  assert.equal(parsed.tip, 10);
});

test("parses a pasted receipt with product and price columns and wrapped names", () => {
  const parsed = parsePastedReceipt(`Producto
1
Sour Trad happy
hour
coca zero
Sake Tempura
Costo Modificacion
Risotto con Res
Pesto
Total
4.730
2.800
7.900
1.000ł
14.900
Total General Mesa
31.330
Consumo Cliente
31.330
Propina Sugerida
3.133
Total c/propina
34.463`);

  assert.deepEqual(parsed.items, [
    { name: "Sour Trad happy hour", qty: 1, price: 4730 },
    { name: "coca zero", qty: 1, price: 2800 },
    { name: "Sake Tempura", qty: 1, price: 7900 },
    { name: "Costo Modificacion", qty: 1, price: 1000 },
    { name: "Risotto con Res Pesto", qty: 1, price: 14900 },
  ]);
  assert.equal(parsed.tip, 10);
});

test("matches headerless product and price columns, skipping summary labels and subtotal", () => {
  const parsed = parsePastedReceipt(`Hamburguesa de la casa
Jugo Tropical
Frappé Frutos rojos
Bebida Personal 350cc
Tartar de atún
Sándwich italiano
Subtotal
PROPINA SUGERIDA 10
Subtotal
Total
12.900
6.900
5.900
5.000
14.900
10.900
56.500`);
  assert.deepEqual(parsed.items.map(({ name, price }) => [name, price]), [
    ["Hamburguesa de la casa", 12900], ["Jugo Tropical", 6900],
    ["Frappé Frutos rojos", 5900], ["Bebida Personal 350cc", 5000],
    ["Tartar de atún", 14900], ["Sándwich italiano", 10900],
  ]);
  assert.equal(parsed.items.reduce((sum, i) => sum + i.price, 0), 56500);
  assert.equal(parsed.tip, 10);
});

test("parses headerless columns without summary labels and with a quantity", () => {
  assert.deepEqual(parsePastedReceipt("2 x Empanada\nJugo\n7.000\n3.000").items, [
    {name:"Empanada", qty:2, price:7000}, {name:"Jugo", qty:1, price:3000},
  ]);
});

test("discards a printed subtotal, suggested tip and grand total after separate columns", () => {
  const parsed = parsePastedReceipt("Pizza\nBebida\nSubtotal\nPropina sugerida 10\nTotal\n10.000\n2.000\n12.000\n1.200\n13.200");
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.tip, 10);
});

test("does not guess at missing or inconsistent prices in separate columns", () => {
  assert.deepEqual(parsePastedReceipt("Pizza\nBebida\nPostre\nTotal\n10.000\n2.000").items, []);
  assert.deepEqual(parsePastedReceipt("Pizza\nBebida\nTotal\n10.000\n2.000\n99.999").items, []);
});
