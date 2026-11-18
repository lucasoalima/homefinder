import type { Filters } from "@/domain/filters";
import { PET_LABELS, PET_POLICIES, PROPERTY_LABELS, WHOLE_UNIT_TYPES } from "@/domain/types";

const field = "h-11 w-full rounded-xl border border-line bg-card px-3 text-[15px]";
const label = "mb-1 block text-sm font-medium";

/** Formulário GET puro: funciona sem JavaScript e mantém a URL compartilhável. */
export function FilterForm({ f, areas }: { f: Filters; areas: string[] }) {
  return (
    <form method="get" action="/" className="space-y-4">
      <input type="hidden" name="q" value={f.q} />
      <input type="hidden" name="view" value={f.view} />
      <input type="hidden" name="display" value={f.display} />
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="maxPrice">Aluguel abaixo de (€)</label>
          <input id="maxPrice" name="maxPrice" type="number" inputMode="numeric" min={300} step={50} defaultValue={f.maxPrice} className={field} />
        </div>
        <div>
          <label className={label} htmlFor="maxCommute">Trajeto máx. (min)</label>
          <input id="maxCommute" name="maxCommute" type="number" inputMode="numeric" min={5} step={5} defaultValue={f.maxCommute ?? ""} placeholder="Qualquer" className={field} />
        </div>
      </div>
      <p className="-mt-2 text-xs text-muted">Trajetos sem rota verificada continuam na lista, sinalizados.</p>

      <div>
        <label className={label} htmlFor="area">Bairro</label>
        <select id="area" name="area" defaultValue={f.area} className={field}>
          <option value="">Todos</option>
          {areas.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
      </div>

      <fieldset>
        <legend className={label}>Pets (dois gatos)</legend>
        <div className="space-y-1.5">
          {PET_POLICIES.filter((p) => p !== "prohibited").map((p) => (
            <label key={p} className="flex items-center gap-2 text-[15px]">
              <input type="checkbox" name="pets" value={p} defaultChecked={f.pets.includes(p)} className="h-4 w-4 accent-[rgb(var(--bay))]" />
              {PET_LABELS[p]}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className={label}>Tipo de imóvel</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {WHOLE_UNIT_TYPES.map((t) => (
            <label key={t} className="flex items-center gap-2 text-[15px]">
              <input type="checkbox" name="types" value={t} defaultChecked={f.types.includes(t)} className="h-4 w-4 accent-[rgb(var(--bay))]" />
              {PROPERTY_LABELS[t]}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="finance">Viabilidade financeira</label>
          <select id="finance" name="finance" defaultValue={f.finance} className={field}>
            <option value="not_incompatible">Ocultar incompatíveis</option>
            <option value="compatible">Só confirmados</option>
            <option value="all">Todos</option>
          </select>
        </div>
        <div>
          <label className={label} htmlFor="furnished">Mobília</label>
          <select id="furnished" name="furnished" defaultValue={f.furnished} className={field}>
            <option value="any">Indiferente</option>
            <option value="yes">Só mobiliados</option>
          </select>
        </div>
      </div>

      <div>
        <label className={label} htmlFor="sort">Ordenar por</label>
        <select id="sort" name="sort" defaultValue={f.sort} className={field}>
          <option value="best_match">Mais adequados</option>
          <option value="newest">Mais recentes</option>
          <option value="price_asc">Menor preço</option>
          <option value="price_desc">Maior preço</option>
          <option value="commute">Menor trajeto até a escola</option>
          <option value="visual">Melhor aparência (fotos analisadas)</option>
        </select>
      </div>

      <label className="flex items-center gap-2 text-[15px]">
        <input type="checkbox" name="showExcluded" value="1" defaultChecked={f.showExcluded} className="h-4 w-4 accent-[rgb(var(--bay))]" />
        Mostrar excluídos e o motivo
      </label>

      <div className="flex gap-2">
        <button type="submit" className="h-11 flex-1 rounded-full bg-bay text-[15px] font-medium text-white dark:text-bg">Aplicar filtros</button>
        <a href="/" className="inline-flex h-11 items-center rounded-full border border-line px-4 text-[15px]">Limpar</a>
      </div>
    </form>
  );
}
