'use client';

import {useEffect, useRef} from 'react';

/** The web shell and the bundled iPad app share the same attendance workflow. */
export default function TeamAttendancePanel() {
  const ref = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let observer: ResizeObserver | undefined;

    // Use one page scrollbar. Keep camera and confirmation dialogs in the
    // visible part of the portal when a long attendance history is open.
    function positionDialogs() {
      const doc = frame?.contentDocument;
      if (!frame || !doc?.body) return;
      const rect = frame.getBoundingClientRect();
      const start = Math.max(0, -rect.top);
      const end = Math.min(rect.height, window.innerHeight - rect.top);
      if (end <= start) return;
      doc.documentElement.style.setProperty('--dialog-midpoint', (start + end) / 2 + 'px');
      doc.documentElement.style.setProperty('--dialog-space', Math.max(1, end - start - 16) + 'px');
    }
    function bind() {
      observer?.disconnect();
      const body = frame?.contentDocument?.body;
      if (!frame || !body) return;
      const fit = () => {
        const height = Math.ceil(body.getBoundingClientRect().height);
        if (height > 0) frame.style.height = height + 'px';
        positionDialogs();
      };
      observer = new ResizeObserver(fit);
      observer.observe(body);
      fit();
    }
    frame.addEventListener('load', bind);
    window.addEventListener('resize', positionDialogs);
    window.addEventListener('scroll', positionDialogs, {passive:true, capture:true});
    bind();
    return () => {
      observer?.disconnect();
      frame.removeEventListener('load', bind);
      window.removeEventListener('resize', positionDialogs);
      window.removeEventListener('scroll', positionDialogs, true);
    };
  }, []);
  return <iframe className="team-attendance-panel" ref={ref} src="/asistencia-equipo/panel"
    title="Asistencia del equipo" allow="camera 'self'" referrerPolicy="same-origin" />;
}
