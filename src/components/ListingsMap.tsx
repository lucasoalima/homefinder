"use client";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";

export interface MapPoint { id: number; lat: number; lng: number; label: string; title: string; approximate: boolean }
export interface MapSchool { lat: number; lng: number }

/** Centro de exibição quando a escola ainda não foi geocodificada (só enquadra o mapa; não é dado). */
const DISPLAY_CENTER: [number, number] = [53.285, -6.14];

export function ListingsMap({ points, school, height = "70vh", interactive = true, linkMarkers = true }: { points: MapPoint[]; school: MapSchool | null; height?: string; interactive?: boolean; linkMarkers?: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let map: import("leaflet").Map | null = null;
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !el.current) return;
      map = L.map(el.current, { zoomControl: interactive, scrollWheelZoom: interactive, dragging: true, attributionControl: true });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      const bounds = L.latLngBounds([]);
      if (school) {
        L.marker([school.lat, school.lng], {
          icon: L.divIcon({ className: "", html: '<div class="af-pin af-school" title="English Path">Escola</div>', iconSize: [0, 0] }),
          zIndexOffset: 1000,
        }).addTo(map);
        bounds.extend([school.lat, school.lng]);
      }
      for (const p of points) {
        const m = L.marker([p.lat, p.lng], {
          icon: L.divIcon({ className: "", html: `<div class="af-pin${p.approximate ? " af-approx" : ""}">${p.label}</div>`, iconSize: [0, 0] }),
          title: p.title,
        }).addTo(map);
        if (linkMarkers) m.on("click", () => { window.location.href = `/listings/${p.id}`; });
        bounds.extend([p.lat, p.lng]);
      }
      if (bounds.isValid()) map.fitBounds(bounds.pad(0.2), { maxZoom: 15 });
      else map.setView(DISPLAY_CENTER, 12);
    })();
    return () => { cancelled = true; map?.remove(); };
  }, [points, school, interactive, linkMarkers]);

  return <div ref={el} style={{ height }} className="w-full overflow-hidden rounded-[20px] ring-1 ring-line" />;
}
