'use strict';
/* Printable papers: quotation, tax invoice, work order. */

function paperHead(title, no, date) {
  const b = S.business;
  return `<header class="p-head">
    <div><div class="p-biz">${esc(b.name)}</div><div>${esc(b.address)}</div><div>Phone ${esc(b.phone)}</div>${b.gstin ? `<div>GSTIN ${esc(b.gstin)}</div>` : ''}</div>
    <div class="p-meta"><div class="p-title">${title}</div><div><b>${esc(no)}</b></div><div>${fmtDate(date, true)}</div></div>
  </header>`;
}
const billTo = j => `<div class="p-to"><span>${j.order ? 'Bill to' : 'For'}</span><b>${esc(j.customer.name)}</b><div>${esc(j.customer.address || j.customer.place)}</div><div>${esc(j.customer.phone)}</div></div>`;

function moneyTable(j, withHsn) {
  const t = jobTotals(j);
  return `<div class="p-scroll"><table class="p-table">
    <thead><tr><th>#</th><th>Item</th>${withHsn ? '<th>HSN/SAC</th>' : ''}<th>Measurement</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead>
    <tbody>${j.items.map((it, i) => `<tr><td>${i + 1}</td><td><b>${esc(it.typeName)}</b>${it.room || it.label || it.spec ? `<br><small>${esc([it.room, it.label, it.spec].filter(Boolean).join(' · '))}</small>` : ''}</td>${withHsn ? `<td>${esc(it.hsn || '')}</td>` : ''}
      <td>${esc(dimText(it))}</td><td class="r">${fmtNum(calcQty(it))} ${esc(it.unit)}</td><td class="r">${money(it.rate)}</td><td class="r">${money(itemAmount(it))}</td></tr>`).join('')}</tbody>
  </table></div>
  <dl class="p-totals">
    <dt>Subtotal</dt><dd>${money(t.subtotal)}</dd>
    ${t.discount ? `<dt>Discount</dt><dd>- ${money(t.discount)}</dd><dt>Taxable value</dt><dd>${money(t.taxable)}</dd>` : ''}
    ${t.gstOn ? `<dt>CGST</dt><dd>${money(t.gst / 2)}</dd><dt>SGST</dt><dd>${money(t.gst / 2)}</dd>` : ''}
    <dt class="grand">Total</dt><dd class="grand">${money(t.total)}</dd>
  </dl>
  <p class="p-words">Rupees ${inWords(t.total)} only</p>`;
}
function roomSummary(j) {
  const rooms = [...new Set(j.items.map(it => it.room || 'Whole project'))];
  if (rooms.length < 2) return '';
  return `<dl class="p-totals p-stages"><dt class="p-cap">By room, before tax</dt><dd></dd>${rooms.map(r =>
    `<dt>${esc(r)}</dt><dd>${money(j.items.filter(it => (it.room || 'Whole project') === r).reduce((s, it) => s + itemAmount(it), 0))}</dd>`).join('')}</dl>`;
}
function upiBlock(j, amount, label) {
  const link = upiLink(j, amount);
  if (!link || amount <= 0) return '';
  return `<div class="p-upi"><div class="qr">${qrSvg(link)}</div><div><b>${label}: ${money(amount)}</b><div>Scan with any UPI app</div><div>UPI ID: ${esc(S.business.upi)}</div><div>Note: ${esc(j.quote ? j.quote.no : j.ref)}</div></div></div>`;
}

function docHtml(j, kind) {
  const t = jobTotals(j), b = S.business;
  if (kind === 'quote') {
    return paperHead('Quotation', j.quote.no, j.quote.date) + billTo(j) + moneyTable(j, false) +
      roomSummary(j) +
      `<dl class="p-totals p-stages"><dt class="p-cap">Payment stages</dt><dd></dd>${milestones(j).map(m => `<dt>${esc(m.label)} (${m.pct}%)</dt><dd>${money(m.amount)}</dd>`).join('')}</dl>` +
      upiBlock(j, t.advance, `${scheduleOf(j)[0].label} to confirm`) +
      `<footer class="p-foot"><p>Valid for ${b.validDays} days from the date above.</p><p>${esc(b.terms)}</p></footer>`;
  }
  if (kind === 'invoice') {
    return paperHead(b.gstin ? 'Tax invoice' : 'Invoice', j.order.invNo, j.order.at.slice(0, 10)) + billTo(j) + moneyTable(j, true) +
      `<dl class="p-totals">${j.payments.map(p => `<dt>Received ${fmtDate(p.at, true)}, ${esc(p.method)}</dt><dd>${money(p.amount)}</dd>`).join('')}
        <dt class="grand">Balance due</dt><dd class="grand">${money(Math.max(0, t.balance))}</dd></dl>` +
      upiBlock(j, t.balance, 'Balance') +
      `<footer class="p-foot"><p>${esc(b.terms)}</p><p class="p-sign">For ${esc(b.name)}<br><br>Authorised signatory</p></footer>`;
  }
  const items = j.items.filter(it => it.fulfillment === 'outsourced');
  return paperHead('Work order', j.ref, todayISO()) +
    `<div class="p-scroll"><table class="p-table"><thead><tr><th>#</th><th>Item</th><th>Position</th><th>Measurement</th><th class="r">Qty</th><th>Note</th></tr></thead>
    <tbody>${items.map((it, i) => `<tr><td>${i + 1}</td><td><b>${esc(it.typeName)}</b></td><td>${esc(it.label)}</td><td>${esc(dimText(it))}</td><td class="r">${fmtNum(calcQty(it))} ${esc(it.unit)}</td><td>${esc(it.notes)}</td></tr>`).join('')}</tbody></table></div>
    <footer class="p-foot"><p>Please confirm the delivery date. Prices are not shown on this order.</p></footer>`;
}
function docText(j, kind) {
  if (kind === 'quote') return quoteMessage(j);
  if (kind === 'workorder') return workOrderMessage(j, j.items.filter(it => it.fulfillment === 'outsourced'));
  const t = jobTotals(j);
  return [`Invoice ${j.order.invNo} from ${S.business.name}`, `Customer: ${j.customer.name}`, '', ...j.items.map((it, i) => `${i + 1}. ${itemLine(it, true)}`), '',
    `Total: ${money(t.total)}`, `Received: ${money(t.paid)}`, `Balance: ${money(Math.max(0, t.balance))}`, S.business.upi ? `UPI: ${S.business.upi}` : ''].join('\n');
}

ACT.doc = d => {
  const j = jobById(d.id), kind = d.kind;
  if (kind === 'invoice' && !j.order) return toast('The invoice is created when the customer accepts the quote');
  const text = docText(j, kind);
  const vendor = kind === 'workorder' ? vendorById((j.items.find(it => it.fulfillment === 'outsourced') || { prod: {} }).prod.vendorId) : null;
  const to = kind === 'workorder' ? (vendor ? vendor.phone : '') : j.customer.phone;
  closeSheet();
  $('#doc').innerHTML = `<div class="doc-bar">
      <button type="button" class="btn ghost" data-act="closeDoc">${icon('back')}<span>Back</span></button>
      <div class="actions">
        <a class="btn primary" target="_blank" rel="noopener" href="${esc(waLink(to, text))}"${kind === 'quote' ? ` data-act="quoteSent" data-id="${j.id}"` : ''}>${icon('chat')}<span>WhatsApp</span></a>
        ${btn('Copy text', 'copy', { text })}
        ${inFrame ? '' : btn('Print or save PDF', 'print')}
      </div>
    </div>
    <div class="paper-wrap"><div class="paper">${docHtml(j, kind)}</div></div>`;
  $('#doc').hidden = false;
  document.body.classList.add('doc-open');
};
ACT.closeDoc = () => { $('#doc').hidden = true; $('#doc').innerHTML = ''; document.body.classList.remove('doc-open'); render(); };
ACT.print = () => { try { window.print(); } catch (e) { toast('Printing is not available here'); } };
