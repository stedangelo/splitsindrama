const SKIP_LINE = /^(?:total\b|subtotal\b|propina\b|tip\b|descuento\b|discount\b|iva\b|impuesto\b|servicio\b|boleta\b|folio\b|rut\b|fecha\b|hora\b|mesa\b|garz[oó]n\b|caja\b|ticket\b|gracias\b|vuelto\b|efectivo\b|tarjeta\b|d[eé]bito\b|cr[eé]dito\b|transbank\b|consumo cliente\b)/i;
const PRICE_AT_END = /(?:^|\s)(?:\$\s*)?(\d{1,3}(?:[.,]\d{3})+|\d{3,6})\s*[₩ł€£¥$]?[.,]*\s*$/u;
const STANDALONE_AMOUNT = /^\$?\s*(\d[\d.,]*)\s*[₩ł€£¥$]?[.,]*\s*$/u;
const TOTAL_LABEL = /^total\s*$/i;
const SUMMARY_LABEL = /^(?:total\s+(?:general|mesa|con|c\/)|consumo cliente\b|propina\b|descuento\b|subtotal\b)/i;

function parseItemName(rawName) {
  let name = rawName.replace(/^(?:JM:|Agr\.?|AGR\.?)\s*/i, "").trim();
  let qty = 1;
  const quantity = name.match(/^(?:(\d+)\s*[x×]\s*|[x×]\s*(\d+)\s+)/i);
  if (quantity) {
    qty = Number(quantity[1] || quantity[2]) || 1;
    name = name.slice(quantity[0].length).trim();
  }
  return { name, qty };
}

function parseAmount(line) {
  const match = String(line).match(PRICE_AT_END);
  if (!match) return null;
  const amount = Number(match[1].replace(/[.,]/g, ""));
  return Number.isFinite(amount) && amount > 0 && amount <= 500000 ? amount : null;
}

function mergeWrappedNames(names, targetCount) {
  const groups = names.map(name => ({ text: name, lineCount: 1 }));

  while (groups.length > targetCount) {
    let mergeAt = -1;

    // OCR often puts the last word of a wrapped name alone in lowercase.
    for (let i = 1; i < groups.length; i++) {
      const words = groups[i].text.trim().split(/\s+/);
      if (words.length === 1 && /^[a-záéíóúñ]/.test(words[0])) {
        mergeAt = i;
        break;
      }
    }

    // A lone final word is commonly a wrapped descriptor (e.g. "... Res" / "Pesto").
    if (mergeAt < 0) {
      const last = groups[groups.length - 1];
      if (last.text.trim().split(/\s+/).length === 1 && groups.length > targetCount) {
        mergeAt = groups.length - 1;
      }
    }

    // If there is no clear wrap, join the shortest neighboring lines first.
    if (mergeAt < 0) {
      let shortest = Infinity;
      for (let i = 1; i < groups.length; i++) {
        const score = Math.min(groups[i - 1].text.length, groups[i].text.length);
        if (score < shortest) {
          shortest = score;
          mergeAt = i;
        }
      }
    }

    groups[mergeAt - 1] = {
      text: `${groups[mergeAt - 1].text} ${groups[mergeAt].text}`,
      lineCount: groups[mergeAt - 1].lineCount + groups[mergeAt].lineCount,
    };
    groups.splice(mergeAt, 1);
  }

  return groups.map(group => group.text);
}

function parseColumnarReceipt(lines) {
  const productHeader = lines.findIndex(line => /^productos?\s*$/i.test(line));
  if (productHeader < 0) return null;

  const totalHeader = lines.findIndex((line, index) => index > productHeader && TOTAL_LABEL.test(line));
  if (totalHeader < 0) return null;

  const nameLines = lines.slice(productHeader + 1, totalHeader);
  // Columnar mode only applies when OCR returned a product-name column followed by prices.
  if (!nameLines.length || nameLines.some(line => parseAmount(line) !== null)) return null;

  const names = nameLines.filter(line => line.trim());
  let firstItemQty = 1;
  if (names[0] && /^\d{1,2}$/.test(names[0])) {
    firstItemQty = Math.max(1, Number(names.shift()));
  }

  const prices = [];
  for (const line of lines.slice(totalHeader + 1)) {
    if (SUMMARY_LABEL.test(line)) break;
    const amount = parseAmount(line);
    if (amount !== null) prices.push(amount);
  }
  if (!names.length || !prices.length || names.length < prices.length) return null;

  const groupedNames = mergeWrappedNames(names, prices.length);
  const items = groupedNames.map((rawName, index) => {
    const { name, qty } = parseItemName(rawName);
    return {
      name,
      qty: index === 0 ? firstItemQty : qty,
      price: prices[index],
    };
  }).filter(item => item.name.length >= 2);

  return items.length === prices.length ? items : null;
}

function parseTip(lines, items) {
  let tip = null;
  let tipAmount = null;
  let waitingForTipAmount = false;

  for (const line of lines) {
    const tipMatch = line.match(/propina(?:\s+sugerida)?\s*[:\-]?\s*(\d{1,2})\s*%/i);
    if (tipMatch) {
      tip = Math.min(100, Number(tipMatch[1]));
      continue;
    }
    if (/^propina(?:\s+sugerida)?\s*$/i.test(line)) {
      waitingForTipAmount = true;
      continue;
    }
    if (waitingForTipAmount) {
      tipAmount = parseAmount(line);
      if (tipAmount !== null) waitingForTipAmount = false;
    }
  }

  if (tip === null && tipAmount !== null) {
    const subtotal = items.reduce((sum, item) => sum + item.price, 0);
    if (subtotal > 0) tip = Math.round(tipAmount / subtotal * 100);
  }
  return tip;
}

export function parsePastedReceipt(text) {
  const lines = String(text || "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const columnarItems = parseColumnarReceipt(lines);
  if (columnarItems) return { items: columnarItems, tip: parseTip(lines, columnarItems) };

  const items = [];
  let pendingName = "";

  for (const line of lines) {
    if (SKIP_LINE.test(line)) {
      pendingName = "";
      continue;
    }

    const priceMatch = line.match(PRICE_AT_END);
    if (priceMatch) {
      const price = Number(priceMatch[1].replace(/[.,]/g, ""));
      const sameLineName = line.slice(0, priceMatch.index).trim().replace(/\$\s*$/, "").trim();
      const rawName = [pendingName, sameLineName].filter(Boolean).join(" ");
      const { name, qty } = parseItemName(rawName);
      if (name.length >= 2 && price >= 100 && price <= 500000) {
        items.push({ name, qty, price });
      }
      pendingName = "";
      continue;
    }

    if (STANDALONE_AMOUNT.test(line)) {
      pendingName = "";
      continue;
    }

    pendingName = [pendingName, line].filter(Boolean).join(" ");
  }

  return { items, tip: parseTip(lines, items) };
}
