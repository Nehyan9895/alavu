'use strict';
/* Line item factory, and the made-up sample shop shown on first open. */

function itemFromType(t, v = {}) {
  return {
    id: uid(), typeId: t.id, typeName: t.name, mode: t.mode, unit: t.unit, rate: t.rate,
    fulfillment: t.fulfillment, hsn: t.hsn, gst: t.gst, minQty: t.minQty || 0, wastePct: t.wastePct || 0,
    inputUnit: S.business.inputUnit || 'cm', room: '', label: '', spec: '', approved: false, w: '', h: '', len: '', qty: '', count: 1, notes: '', photoId: '',
    ...v,
  };
}

function seedDemo() {
  S = blankState({
    name: 'Laya Interiors', owner: 'Arun Menon', phone: '9000000100',
    address: 'MG Road, Kochi, Kerala 682016', gstin: '32AAAAA0000A1Z5', upi: 'laya.demo@upi', schedule: 'Booking 10, Before production 40, On delivery 40, Handover 10',
  });
  S.demo = true; S.demoV = 3;
  S.users.push(
    { id: uid(), name: 'Divya S', phone: '9000000101', roles: ['sales', 'accounts'] },
    { id: uid(), name: 'Sajan P', phone: '9000000102', roles: ['measurer', 'installer'] },
    { id: uid(), name: 'Biju K', phone: '9000000103', roles: ['workshop'] },
  );
  const sajan = S.users[2].id;
  for (const k of ['interior', 'curtains', 'wallpaper', 'flooring', 'ceiling', 'modular']) S.types.push(...typesFromTrade(k));
  S.vendors.push(
    { id: uid(), name: 'Malabar Blinds Works', phone: '9000000201', makes: 'Roman, Venetian, Wooden, Vertical' },
    { id: uid(), name: 'Kochi Woodcraft', phone: '9000000203', makes: 'Wall panelling, TV unit, Custom sofa, Upholstered headboard' },
    { id: uid(), name: 'Cochin Print House', phone: '9000000202', makes: 'Customised wall mural' },
  );
  const T = n => S.types.find(t => t.name === n);
  const item = (n, label, v) => itemFromType(T(n), { room: label, ...v });
  const at = d => new Date(Date.now() + d * 864e5).toISOString();
  const mk = (name, phone, place, source, daysAgo) => {
    const j = newJob({ name, phone, place, source });
    j.createdAt = at(-daysAgo);
    return j;
  };
  const visit = (j, d, time, status) => {
    j.leadStage = 'visit_scheduled';
    j.visit = { date: addDays(d), time, assignee: sajan, location: j.customer.place, status };
  };
  const order = (j, daysAgo) => { ensureQuote(j); j.quote.date = addDays(-daysAgo - 1); confirmOrder(j); j.order.at = at(-daysAgo); };
  const pay = (j, amount, method, daysAgo) => j.payments.push({ id: uid(), amount, method, at: at(-daysAgo) });
  const finish = j => j.items.forEach(it => { const f = PROD_FLOW[it.fulfillment]; it.prod.status = f[f.length - 1]; });

  // Oldest first, so the newest lead ends up on top.
  let j = mk('Reshma S', '9000000311', 'Thrippunithura', 'Referral', 48);
  visit(j, -46, '10:30', 'completed');
  j.items = [item('SPC vinyl plank', 'Hall', { w: 420, h: 380 }), item('Skirting', 'Hall', { len: 1500 })];
  order(j, 44); finish(j); pay(j, 12000, 'UPI', 44);
  j.install = { date: addDays(-38), assignee: sajan, status: 'done', doneAt: at(-38) };
  pay(j, jobTotals(j).balance, 'UPI', 37);

  j = mk('Ajay Das', '9000000310', 'Palarivattom', 'Walk-in', 24);
  visit(j, -22, '16:00', 'completed');
  j.items = [item('Zebra blind', 'Living room', { w: 180, h: 210 }), item('Zebra blind', 'Bedroom', { w: 120, h: 150, count: 2 })];
  order(j, 20); finish(j); pay(j, 6000, 'Cash', 20);
  j.install = { date: addDays(-14), assignee: sajan, status: 'done', doneAt: at(-14) };
  pay(j, jobTotals(j).balance, 'UPI', 14);

  j = mk('Manoj K', '9000000312', 'Kalamassery', 'Google', 15);
  j.leadStage = 'lost'; j.notes = 'Went with a cheaper local quote.';

  j = mk('Nisha George', '9000000309', 'Kadavanthra', 'Architect', 16);
  visit(j, -14, '11:00', 'completed');
  j.items = [item('Roman blind', 'Dining', { w: 150, h: 180 }), item('Wallpaper', 'Bedroom feature wall', { w: 360, h: 290 })];
  order(j, 12); finish(j); j.items[0].prod.cost = 3900; j.items[0].prod.vendorPaid = true;
  pay(j, 5000, 'UPI', 12);
  j.install = { date: addDays(-3), assignee: sajan, status: 'done', doneAt: at(-3) };

  j = mk('Vinod Thampi', '9000000308', 'Kakkanad', 'Referral', 12);
  visit(j, -10, '15:00', 'completed');
  j.items = [item('Gypsum false ceiling', 'Living room', { w: 520, h: 410 }), item('Cove with profile light', 'Living room', { len: 1860 }), item('Spotlight cut-out', 'Living room', { qty: 12 })];
  order(j, 8); pay(j, 15000, 'Bank transfer', 8);
  j.install = { date: addDays(0), assignee: sajan, status: 'scheduled' };

  j = mk('Lakshmi Iyer', '9000000307', 'Elamakkara', 'Instagram', 11);
  visit(j, -9, '10:00', 'completed');
  j.items = [item('Design consultation', '2 BHK, carpet area', { qty: 980 }), item('Wardrobe with shutters', 'Master bedroom', { w: 240, h: 210 }), item('Sheer curtain', 'Balcony door', { w: 240, h: 230 })];
  order(j, 7); finish(j); pay(j, 60000, 'Bank transfer', 7);

  j = mk('Suresh Babu', '9000000306', 'Tripunithura', 'Walk-in', 6);
  visit(j, -5, '17:00', 'completed');
  j.items = [item('Customised wall mural', 'Kids room', { w: 300, h: 270 }), item('Wallpaper', 'Study', { w: 280, h: 270 })];
  order(j, 2);

  j = mk('Meera Pillai', '9000000305', 'Kaloor', 'Referral', 9);
  visit(j, -7, '11:30', 'completed');
  j.items = [
    item('Zebra blind', 'Living room window', { w: 240, h: 210 }),
    item('Zebra blind', 'Kitchen', { w: 110, h: 120 }),
    item('Roman blind', 'Master bedroom', { w: 160, h: 200 }),
    item('Curtain track', 'Living room', { len: 300 }),
  ];
  order(j, 4); pay(j, 8500, 'UPI', 4);
  j.items[0].prod.status = 'in_progress'; j.items[2].prod.status = 'sent'; j.items[2].prod.cost = 4600;

  j = mk('Thomas Kurian', '9000000304', 'Fort Kochi', 'Phone call', 5);
  visit(j, -3, '09:30', 'completed');
  j.items = [item('Laminate wood floor', 'Bedroom 1', { w: 365, h: 330 }), item('Laminate wood floor', 'Bedroom 2', { w: 340, h: 300 }), item('Skirting', 'Both rooms', { len: 2670 })];
  ensureQuote(j); j.quote.status = 'sent'; j.quote.date = addDays(-2); j.quote.sentAt = at(-2);

  j = mk('Deepa Krishnan', '9000000303', 'Vyttila', 'Instagram', 3);
  visit(j, -1, '14:00', 'completed');
  j.items = [item('Wall panelling', 'Reception back wall', { w: 380, h: 270 }), item('Venetian blind', 'Office cabin', { w: 135, h: 150, count: 3 }), item('Decorative light', 'Reception', { qty: 4 })];
  ensureQuote(j); j.quote.date = addDays(-1);

  j = mk('Rahul Nair', '9000000302', 'Aluva', 'Google', 2);
  visit(j, 1, '10:00', 'pending'); j.notes = 'New flat, 3 BHK. Wants blinds in all rooms.';

  j = mk('Fathima Rahman', '9000000301', 'Panampilly Nagar', 'Architect', 2);
  visit(j, 0, '11:00', 'pending'); j.notes = 'Referred by the architect. Full 3 BHK interior: wardrobes, curtains, one wallpaper wall.';

  j = mk('Joseph Mathew', '9000000300', 'Edappally', 'Referral', 1);
  j.leadStage = 'contacted'; j.preferredDate = addDays(2);

  j = mk('Anjali Varma', '9000000299', 'Kakkanad', 'Instagram', 0);
  j.notes = 'Asked for zebra blinds, 4 windows.';

  // Selections, handover targets and a few expenses, so every screen has something real to show.
  const by = n => S.jobs.find(x => x.customer.name === n);
  Object.assign(by('Lakshmi Iyer').items[1], { spec: 'Walnut laminate, matt, soft-close hinges', approved: true });
  Object.assign(by('Deepa Krishnan').items[0], { spec: 'Fluted oak veneer, matt PU finish' });
  Object.assign(by('Meera Pillai').items[2], { spec: 'Linen blend, colour Sand 04', approved: true });
  by('Meera Pillai').dueDate = addDays(6); by('Lakshmi Iyer').dueDate = addDays(3);
  S.expenses.push(
    { id: uid(), date: addDays(-6), amount: 4200, category: 'Materials', jobId: by('Lakshmi Iyer').id, note: 'Hinges and channels' },
    { id: uid(), date: addDays(-3), amount: 1800, category: 'Transport', jobId: by('Nisha George').id, note: 'Delivery van' },
    { id: uid(), date: addDays(-2), amount: 18000, category: 'Rent', jobId: '', note: 'Studio rent' },
  );
}
