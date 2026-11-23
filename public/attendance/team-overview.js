'use strict';

// The admin page and the bundled WKWebView use the same private photo reader.
// Only the server's snapshot determines presence. The clock advances its elapsed times locally.
window.AttendanceDashboard = class AttendanceDashboard {
  constructor(openHistory, employeeActions, editPhoto) {
    this.openHistory = openHistory;
    this.editPhoto = editPhoto;
    this.employeeActions = employeeActions;
    this.photos = new Map();
    this.people = [];
    this.selected = null;
    this.screen = 'overview';
    this.clockFormat = new Intl.DateTimeFormat('es-CO', {timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
    this.dateFormat = new Intl.DateTimeFormat('es-CO', {timeZone: zone, day: 'numeric', month: 'short'});
    this.fullDate = new Intl.DateTimeFormat('es-CO', {timeZone: zone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'});
    $('backTeam').onclick = () => {
      $('directory').classList.remove('show-profile');
      this.focusPerson();
    };
  }
  time(iso) { return this.clockFormat.format(new Date(iso)); }
  day(iso) { return new Date(Date.parse(iso) - 5 * 3600000).toISOString().slice(0, 10); }
  duration(ms) {
    const minutes = Math.floor(Math.max(0, ms) / 60000);
    const hours = Math.floor(minutes / 60), rest = minutes % 60;
    return hours ? hours + ' h' + (rest ? ' ' + rest + ' min' : '') : rest + ' min';
  }
  now() { return this.asOf == null ? Date.now() : this.asOf + performance.now() - this.synced; }
  tick() {
    const now = this.now();
    $('adminClock').textContent = this.clockFormat.format(now);
    const date = this.fullDate.format(now);
    $('adminDate').textContent = date[0].toUpperCase() + date.slice(1);
    for (const node of $('directory').querySelectorAll('[data-since]'))
      node.textContent = this.duration(now - Number(node.dataset.since));
  }
  update(feed, screen, deviceInfo) {
    this.asOf = Date.parse(feed.asOf);
    this.synced = performance.now();
    this.dayKey = feed.day;
    this.people = feed.people;
    this.screen = screen;
    const signature = JSON.stringify([screen, feed.day, feed.people, deviceInfo]);
    if (this.signature !== signature) {
      this.signature = signature;
      this.draw();
    }
    this.updatePictures();
    this.tick();
  }
  liveSince(iso) {
    const node = el('span', '');
    node.dataset.since = String(Date.parse(iso));
    node.textContent = this.duration(this.now() - Number(node.dataset.since));
    return node;
  }
  group(p) {
    if (!p.active) return 'inactive';
    if (p.shifts[0]?.exitAt === null) return 'work';
    return p.lastAt && this.day(p.lastAt) === this.dayKey ? 'out' : 'none';
  }
  label(p) {
    return {work: 'Laborando', out: 'Con salida', none: 'Sin marcación hoy', inactive: 'Inactivo'}[this.group(p)];
  }
  avatar(p, large = false) {
    const box = el('span', '');
    box.className = large ? 'profile-portrait' : 'avatar' + (this.group(p) === 'work' ? ' on-shift' : '');
    const initials = p.name.trim().split(/\s+/u).map(part => Array.from(part)[0]);
    box.textContent = [initials[0], ...(initials.length > 1 ? [initials.at(-1)] : [])].join('').toLocaleUpperCase('es');
    if (!large) box.setAttribute('aria-hidden', 'true');
    if (p.photoVersion > 0) {
      const img = document.createElement('img');
      img.dataset.portrait = p.id + '/' + p.photoVersion;
      img.alt = large ? 'Foto de perfil de ' + p.name : '';
      img.hidden = true;
      img.onerror = () => { img.hidden = true; };
      box.append(img);
    }
    return box;
  }
  clearPictures() {
    for (const item of this.photos.values()) if (item.url) URL.revokeObjectURL(item.url);
    this.photos.clear();
    for (const img of $('directory').querySelectorAll('[data-portrait]')) {
      img.hidden = true;
      img.removeAttribute('src');
    }
  }
  clear() {
    this.clearPictures();
    this.people = [];
    this.selected = null;
    this.signature = null;
    this.asOf = null;
    $('directory').classList.remove('show-profile');
    $('profileActions').hidden = true;
    $('profileActions').open = false;
    for (const key of ['overview','profileContent','peopleList','personActions','peopleCount']) $(key).replaceChildren();
  }
  updatePictures() {
    if (document.hidden || $('directory').hidden) return;
    const targets = new Map();
    for (const img of $('directory').querySelectorAll('[data-portrait]')) {
      if (img.parentElement.closest('[hidden]')) continue;
      const key = img.dataset.portrait;
      if (!targets.has(key)) targets.set(key, []);
      targets.get(key).push(img);
    }
    for (const [key, item] of this.photos) {
      if (!targets.has(key)) {
        if (item.url) URL.revokeObjectURL(item.url);
        this.photos.delete(key);
      }
    }
    for (const [key, images] of targets) {
      const cached = this.photos.get(key);
      if (cached?.url) {
        for (const img of images) if (img.src !== cached.url) { img.src = cached.url; img.hidden = false; }
      } else if (!cached) {
        const pending = {};
        this.photos.set(key, pending);
        const [employee, version] = key.split('/');
        api(null, {profilePhoto: employee, version}).then(result => {
          if (this.photos.get(key) !== pending || document.hidden) return;
          pending.url = portraitURL(result.jpeg);
          for (const img of $('directory').querySelectorAll('[data-portrait]')) {
            if (img.dataset.portrait === key) { img.src = pending.url; img.hidden = false; }
          }
        }).catch(() => { if (this.photos.get(key) === pending) this.photos.delete(key); });
      }
    }
  }
  focusPerson() {
    const row = Array.from($(this.screen).querySelectorAll('[data-person]')).find(b => b.dataset.person === this.selected);
    row?.focus({preventScroll: true});
  }
  select(person) {
    this.selected = person.id;
    $('profileActions').open = false;
    $('directory').classList.add('show-profile');
    this.draw();
    this.updatePictures();
    if (matchMedia('(max-width: 675px)').matches) {
      $('backTeam').focus();
    } else this.focusPerson();
  }
  personRow(p, compact = false) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = compact ? 'quiet-person' : 'employee-row';
    row.dataset.person = p.id;
    row.setAttribute('aria-pressed', String(p.id === this.selected));
    row.setAttribute('aria-label', 'Ver ficha de ' + p.name + ' · ' + this.label(p));
    row.onclick = () => this.select(p);
    row.append(this.avatar(p));
    if (compact) {
      row.append(el('span', p.name));
      return row;
    }
    const identity = el('span', ''), value = el('span', ''), progress = el('b', '');
    identity.className = 'employee-id';
    value.className = 'row-value';
    identity.append(el('b', p.name));
    if (this.screen === 'people') {
      identity.append(el('small', p.code));
      value.append(el('span', this.label(p)));
    } else if (this.group(p) === 'work') {
      const start = p.shifts[0].entryAt;
      const date = this.day(start) === this.dayKey ? '' : ' · ' + this.dateFormat.format(new Date(start));
      identity.append(el('small', 'Entrada ' + this.time(start) + date));
      progress.append(this.liveSince(start));
      value.append(progress, el('small', 'en jornada'));
    } else {
      identity.append(el('small', 'Salida ' + this.time(p.lastAt)));
      value.append(el('b', p.closedToday ? this.duration(p.todayMs) : '—'), el('small', 'total hoy'));
    }
    const arrow = el('span', '›'); arrow.className = 'row-arrow'; arrow.setAttribute('aria-hidden', 'true');
    row.append(identity, value, arrow);
    return row;
  }
  draw() {
    const active = this.people.filter(p => p.active);
    const working = active.filter(p => this.group(p) === 'work').sort((a,b) => a.shifts[0].entryAt.localeCompare(b.shifts[0].entryAt));
    const displayed = this.screen === 'people' ? this.people : active;
    let selected = displayed.find(p => p.id === this.selected);
    if (!selected) {
      selected = working[0] || displayed[0];
      this.selected = selected?.id || null;
      $('directory').classList.remove('show-profile');
      $('profileActions').open = false;
    }
    const roster = $('overview');
    roster.replaceChildren();
    $('peopleList').replaceChildren();
    if (this.screen === 'people') {
      $('peopleCount').textContent = displayed.length === 1 ? '1 empleado' : displayed.length + ' empleados';
      $('peopleList').append(...displayed.map(p => this.personRow(p)));
      if (!displayed.length) $('peopleList').append(el('p', 'Agrega al primer empleado para empezar.'));
    } else {
      const head = el('div', '');
      head.className = 'working-head';
      head.append(el('h2', 'Laborando ahora'), el('small', working.length + ' de ' + active.length));
      roster.append(head, ...working.map(p => this.personRow(p)));
      if (!working.length) roster.append(el('p', active.length ? 'Nadie tiene una jornada abierta.' : 'Todavía no hay empleados activos.'));
      const groups = [
        ['Con salida hoy', active.filter(p => this.group(p) === 'out').sort((a,b) => b.lastAt.localeCompare(a.lastAt))],
        ['Sin marcación hoy', active.filter(p => this.group(p) === 'none')]
      ];
      for (const [title, members] of groups) {
        const heading = el('h3', title);
        heading.className = 'group-title';
        heading.append(el('small', String(members.length)));
        const list = el('div', '');
        const compact = title === 'Sin marcación hoy';
        if (compact) list.className = 'quiet-list';
        list.append(...members.map(p => this.personRow(p, compact)));
        roster.append(heading, list);
      }
    }
    $('backTeam').textContent = this.screen === 'people' ? '‹ Volver a Personal' : '‹ Volver al equipo';
    const actions = $('profileActions');
    actions.hidden = !selected || this.screen !== 'people';
    $('personActions').replaceChildren();
    if (!actions.hidden) $('personActions').append(...this.employeeActions(selected));
    this.drawProfile(selected);
  }
  drawProfile(p) {
    const panel = $('profileContent');
    panel.replaceChildren();
    if (!p) { panel.append(el('p', 'La ficha aparece al seleccionar un empleado.')); return; }
    const top = el('div',''), heading = el('div',''), identity = el('div','');
    top.className = 'profile-caption'; top.append(el('span','Ficha de empleado'), el('small',p.code));
    heading.className = 'profile-identity';
    const state = this.group(p), badge = el('span', this.label(p)), detail = el('small','');
    badge.className = 'presence ' + state;
    if (state === 'work') {
      const at = p.shifts[0].entryAt;
      const startDate = this.day(at) === this.dayKey ? '' : ' del ' + this.dateFormat.format(new Date(at));
      detail.append('Entrada ' + this.time(at) + startDate + ' · ', this.liveSince(at));
    } else if (state === 'out') {
      detail.textContent = 'Salida ' + this.time(p.lastAt) + (p.closedToday ? ' · ' + this.duration(p.todayMs) + ' hoy' : '');
    } else detail.textContent = p.lastAt ? 'Última marcación · ' + when(p.lastAt) : 'Sin marcaciones registradas';
    identity.append(el('h2',p.name), badge, detail);
    if (this.screen === 'people') {
      const edit = button(p.photoVersion ? 'Cambiar foto de perfil' : 'Agregar foto de perfil', () => this.editPhoto(p));
      edit.className = 'text-control'; identity.append(edit);
    }
    heading.append(this.avatar(p,true), identity);
    const stats = el('div',''), pair = el('div','');
    stats.className = 'profile-stats'; pair.className = 'stat-pair';
    stats.append(el('small','Últimos 7 días · ' + p.closedCount + (p.closedCount === 1 ? ' jornada cerrada' : ' jornadas cerradas')));
    for (const [title, ms] of [['Promedio por jornada', p.totalMs / p.closedCount],['Tiempo acumulado', p.totalMs]]) {
      const item = el('div','');
      item.append(el('span', title), el('b', p.closedCount ? this.duration(Math.round(ms / 60000) * 60000) : '—'));
      pair.append(item);
    }
    stats.append(pair);
    panel.append(top, heading, stats, el('h3','Historial de jornadas'));
    if (p.shifts.length) {
      const table = document.createElement('table');
      table.className = 'shift-table'; table.setAttribute('aria-label','Jornadas recientes de ' + p.name);
      const header = table.createTHead().insertRow();
      for (const name of ['Fecha','Entrada','Salida','Duración']) { const th = el('th',name); th.scope = 'col'; header.append(th); }
      const body = table.createTBody();
      for (const shift of p.shifts) {
        const startDay = this.day(shift.entryAt), date = this.dateFormat.format(new Date(shift.entryAt));
        const row = body.insertRow();
        const link = button((startDay === this.dayKey ? 'Hoy · ' : '') + date, () => this.openHistory(p,startDay));
        link.className = 'text-control'; link.setAttribute('aria-label','Ver marcaciones del ' + date + ' de ' + p.name);
        row.insertCell().append(link);
        row.insertCell().textContent = this.time(shift.entryAt);
        const exit = row.insertCell();
        if (!shift.exitAt) { exit.textContent = p.active ? 'En curso' : 'Sin salida'; if (p.active) exit.className = 'in-progress'; }
        else if (this.day(shift.exitAt) !== startDay) {
          const end = button(this.time(shift.exitAt) + ' · ' + this.dateFormat.format(new Date(shift.exitAt)), () => this.openHistory(p,this.day(shift.exitAt)));
          end.className = 'text-control'; exit.append(end);
        } else exit.textContent = this.time(shift.exitAt);
        row.insertCell().textContent = shift.exitAt ? this.duration(Date.parse(shift.exitAt) - Date.parse(shift.entryAt)) : '—';
      }
      panel.append(table);
    } else panel.append(el('p','Sin jornadas en este período.'));
    if (p.lastAt) {
      const more = button('Ver todas sus marcaciones', () => this.openHistory(p,''));
      more.className = 'text-control all-marks';
      const arrow = el('span','›'); arrow.setAttribute('aria-hidden','true');
      more.append(arrow); panel.append(more);
    }
  }
};
