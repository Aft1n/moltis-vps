<script setup lang="ts">
// A small form the assistant asks the user to fill. Submit sends the answers as one chat message.
import type { GenBlock } from '~/utils/genui'
import { useGenResolved } from '~/composables/useGenResolved'

type Kind = 'text' | 'textarea' | 'number' | 'date' | 'time' | 'select' | 'toggle' | 'chips' | 'rating'
interface Field { name: string; label: string; type: Kind; placeholder: string; hint: string; required: boolean; options: { value: string; label: string }[] }
type Value = string | number | boolean | null

const props = defineProps<{ block: GenBlock; blockId: string }>()
const emit = defineEmits<{ action: [text: string] }>()
const { get, resolve } = useGenResolved()

const KINDS: Kind[] = ['text', 'textarea', 'number', 'date', 'time', 'select', 'toggle', 'chips', 'rating']
const WIDE: Kind[] = ['textarea', 'chips', 'rating']
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')

const fields = computed<Field[]>(() => {
  const raw: unknown[] = Array.isArray(props.block.fields) ? props.block.fields : []
  const seen = new Set<string>()
  const out: Field[] = []
  for (const f of raw.slice(0, 24)) {
    if (!f || typeof f !== 'object') continue
    const r = f as Record<string, unknown>
    const name = str(r.name) || str(r.label)
    if (!name || seen.has(name)) continue
    seen.add(name)
    const type = KINDS.includes(r.type as Kind) ? (r.type as Kind) : 'text'
    const options = (Array.isArray(r.options) ? r.options : []).map((o: unknown) => {
      if (typeof o === 'string' || typeof o === 'number') return { value: String(o), label: String(o) }
      const or = o && typeof o === 'object' ? (o as Record<string, unknown>) : {}
      const value = str(or.value) || str(or.label)
      return { value, label: str(or.label) || value }
    }).filter((o) => o.value).slice(0, 20)
    // A choice field with nothing to choose degrades to free text instead of an empty control.
    out.push({ name, label: str(r.label) || name, type: (type === 'select' || type === 'chips') && !options.length ? 'text' : type, placeholder: str(r.placeholder), hint: str(r.hint), required: r.required === true, options })
  }
  return out
})

function initial(f: Field, v: unknown): Value {
  if (f.type === 'toggle') return v === true
  if (f.type === 'rating') return typeof v === 'number' && v >= 1 && v <= 5 ? Math.round(v) : 0
  if (f.type === 'number') return typeof v === 'number' ? v : str(v)
  const s = str(v)
  return (f.type === 'select' || f.type === 'chips') && !f.options.some((o) => o.value === s) ? '' : s
}
const values = reactive<Record<string, Value>>({})
const errors = reactive<Record<string, string>>({})
watchEffect(() => {
  const raw = Array.isArray(props.block.fields) ? props.block.fields : []
  for (const f of fields.value) {
    if (f.name in values) continue
    const src = raw.find((r) => r && typeof r === 'object' && (str(r.name) || str(r.label)) === f.name)
    values[f.name] = initial(f, src?.value)
  }
})

const title = computed(() => str(props.block.title) || 'Form')
const resolved = computed(() => get(props.blockId))
/** What was sent from this page view; after a reload only the "Submitted" status survives. */
const submitted = ref<{ label: string; value: string }[] | null>(null)
const formEl = useTemplateRef<HTMLFormElement>('formEl')

function display(f: Field): string {
  const v = values[f.name]
  if (f.type === 'toggle') return v ? 'Yes' : 'No'
  if (f.type === 'rating') return v ? `${v}/5` : ''
  if (f.type === 'select' || f.type === 'chips') return f.options.find((o) => o.value === v)?.label ?? ''
  return v === null || v === undefined ? '' : String(v).trim()
}

function submit() {
  if (resolved.value) return
  for (const k of Object.keys(errors)) delete errors[k]
  for (const f of fields.value) if (f.required && f.type !== 'toggle' && !display(f)) errors[f.name] = `${f.label} is required`
  const firstBad = fields.value.find((f) => errors[f.name])
  if (firstBad) {
    formEl.value?.querySelector<HTMLElement>(`[data-field="${CSS.escape(firstBad.name)}"] :is(input, textarea, select, [role=radio][tabindex="0"], [role=switch])`)?.focus()
    return
  }
  const lines = fields.value.map((f) => ({ label: f.label, value: display(f) })).filter((l) => l.value)
  submitted.value = lines
  resolve(props.blockId, { label: 'Submitted', outcome: 'done' })
  emit('action', `${str(props.block.send) || title.value}:\n${lines.map((l) => `- ${l.label}: ${l.value}`).join('\n')}`)
}

function pick(f: Field, v: Value) {
  values[f.name] = v
  delete errors[f.name]
}
/** Arrow keys move the selection inside a radiogroup (chips, rating), as native radios do. */
function onArrow(e: KeyboardEvent, f: Field, all: Value[]) {
  const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
  if (!step) return
  e.preventDefault()
  const group = e.currentTarget as HTMLElement
  const i = all.indexOf(values[f.name] ?? null)
  const next = all[(Math.max(i, step > 0 ? -1 : 0) + step + all.length) % all.length]!
  pick(f, next)
  nextTick(() => group.querySelector<HTMLElement>('[tabindex="0"]')?.focus())
}
const stars = [1, 2, 3, 4, 5]
const ring = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
</script>

<template>
  <section class="rounded-2xl border border-line bg-surface-2/50 p-4" :aria-label="title">
    <div class="flex items-start gap-3">
      <span class="grid size-8 shrink-0 place-items-center rounded-xl bg-surface-3 text-muted" aria-hidden="true">
        <Icon name="lucide:clipboard-list" class="size-4" />
      </span>
      <div class="min-w-0 flex-1 pt-1">
        <h3 class="text-[14px] font-medium break-words text-fg">{{ title }}</h3>
        <p v-if="str(block.description)" class="mt-1 text-[13px] leading-relaxed break-words text-muted">{{ str(block.description) }}</p>
      </div>
    </div>

    <div aria-live="polite">
      <template v-if="resolved">
        <p class="mt-3 flex items-center gap-2 rounded-xl bg-surface-3 px-3 py-2.5 text-[13px] font-medium text-fg">
          <Icon name="lucide:check" class="size-4 shrink-0 text-success" aria-hidden="true" />Submitted
        </p>
        <dl v-if="submitted?.length" class="mt-2 divide-y divide-line rounded-xl border border-line bg-surface/50 px-3">
          <div v-for="(l, i) in submitted" :key="i" class="flex flex-col gap-0.5 py-2 text-[13px] sm:flex-row sm:gap-3">
            <dt class="shrink-0 text-faint sm:w-36 sm:truncate">{{ l.label }}</dt>
            <dd class="min-w-0 break-words whitespace-pre-line text-fg">{{ l.value }}</dd>
          </div>
        </dl>
        <p v-else-if="!submitted" class="mt-2 text-[12.5px] text-faint">Your answers are in the message you sent.</p>
      </template>
    </div>

    <form v-if="!resolved" ref="formEl" novalidate class="mt-4" @submit.prevent="submit">
      <div class="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
        <div v-for="f in fields" :key="f.name" :data-field="f.name" :class="WIDE.includes(f.type) && 'sm:col-span-2'">
          <!-- radiogroups label themselves; UiField only supplies the hint/error line -->
          <UiField :label="WIDE.includes(f.type) && f.type !== 'textarea' ? undefined : f.label" :required="f.required" :hint="f.hint" :error="errors[f.name]">
            <UiTextarea v-if="f.type === 'textarea'" :model-value="String(values[f.name] ?? '')" autoresize :rows="3" :max-height="280" :placeholder="f.placeholder" @update:model-value="pick(f, $event)" />
            <UiSelect v-else-if="f.type === 'select'" :model-value="String(values[f.name] ?? '')" :options="f.options" :placeholder="f.placeholder || 'Choose…'" @update:model-value="pick(f, $event ?? '')" />
            <div v-else-if="f.type === 'toggle'" class="flex h-11 items-center">
              <UiSwitch :model-value="values[f.name] === true" @update:model-value="pick(f, $event)" />
            </div>
            <template v-else-if="f.type === 'chips'">
              <span :id="`${blockId}-${f.name}-l`" class="text-sm font-medium text-fg">{{ f.label }}<span v-if="f.required" class="text-accent" aria-hidden="true"> *</span></span>
              <div role="radiogroup" :aria-labelledby="`${blockId}-${f.name}-l`" :aria-required="f.required || undefined" class="flex flex-wrap gap-2" @keydown="onArrow($event, f, f.options.map((o) => o.value))">
                <button
                  v-for="(o, oi) in f.options" :key="o.value" type="button" role="radio"
                  :aria-checked="values[f.name] === o.value"
                  :tabindex="values[f.name] === o.value || (!values[f.name] && oi === 0) ? 0 : -1"
                  :class="['press min-h-11 rounded-pill border px-4 text-[14px] transition-colors', ring,
                           values[f.name] === o.value ? 'border-accent bg-accent-soft text-fg' : 'border-line bg-surface/60 text-muted hover:border-line-strong hover:text-fg']"
                  @click="pick(f, o.value)"
                >{{ o.label }}</button>
              </div>
            </template>
            <template v-else-if="f.type === 'rating'">
              <span :id="`${blockId}-${f.name}-l`" class="text-sm font-medium text-fg">{{ f.label }}<span v-if="f.required" class="text-accent" aria-hidden="true"> *</span></span>
              <div role="radiogroup" :aria-labelledby="`${blockId}-${f.name}-l`" :aria-required="f.required || undefined" class="flex gap-1" @keydown="onArrow($event, f, stars)">
                <button
                  v-for="s in stars" :key="s" type="button" role="radio"
                  :aria-checked="values[f.name] === s"
                  :aria-label="`${s} of 5`"
                  :tabindex="values[f.name] === s || (!values[f.name] && s === 1) ? 0 : -1"
                  :class="['press grid size-11 place-items-center rounded-xl hover:bg-surface-3', ring]"
                  @click="pick(f, s)"
                >
                  <Icon name="lucide:star" :class="['size-6 transition-colors', Number(values[f.name]) >= s ? 'fill-current text-warning' : 'text-faint']" aria-hidden="true" />
                </button>
              </div>
            </template>
            <UiInput
              v-else
              :model-value="values[f.name] as string | number"
              :type="f.type"
              :inputmode="f.type === 'number' ? 'decimal' : undefined"
              :placeholder="f.placeholder"
              @update:model-value="pick(f, $event ?? '')"
            />
          </UiField>
        </div>
      </div>
      <div class="mt-4 flex justify-end">
        <UiButton type="submit" variant="solid" icon="lucide:send">{{ str(block.submitLabel) || 'Submit' }}</UiButton>
      </div>
    </form>
  </section>
</template>
