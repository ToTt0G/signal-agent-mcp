const svg = (size: number, body: string, stroke = 1.9) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  inbox: svg(20, `<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>`),
  chats: svg(20, `<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z"/>`),
  people: svg(20, `<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>`),
  bolt: svg(20, `<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>`),
  gear: svg(20, `<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>`),
  search: svg(17, `<circle cx="11" cy="11" r="7.5"/><path d="m20.5 20.5-4.2-4.2"/>`, 2),
  sun: svg(15, `<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>`, 2),
  moon: svg(15, `<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>`, 2),
  monitor: svg(15, `<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>`, 2),
  logout: svg(17, `<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>`, 2),
  upload: svg(20, `<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>`, 2),
  star: svg(16, `<path d="M12 2.5l2.94 5.96 6.56.95-4.75 4.63 1.12 6.54L12 17.5l-5.87 3.08 1.12-6.54L2.5 9.41l6.56-.95z"/>`, 2),
  refresh: svg(16, `<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>`, 2),
  plus: svg(16, `<path d="M12 5v14M5 12h14"/>`, 2.2),
  x: svg(18, `<path d="M18 6 6 18M6 6l12 12"/>`, 2),
  back: svg(20, `<path d="m15 18-6-6 6-6"/>`, 2.2),
  chevron: svg(16, `<path d="m9 18 6-6-6-6"/>`, 2.2),
  chevronDown: svg(16, `<path d="m6 9 6 6 6-6"/>`, 2.2),
  sync: svg(16, `<path d="M3 12a9 9 0 0 1 15.36-6.36L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.36 6.36L3 16"/><path d="M8 16H3v5"/>`, 2),
  link: svg(16, `<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>`, 2),
  phone: svg(16, `<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>`, 2),
  alert: svg(18, `<circle cx="12" cy="12" r="9.5"/><path d="M12 7.5v5M12 16h.01"/>`, 2),
  check: svg(20, `<path d="M20 6 9 17l-5-5"/>`, 2.2),
};
