<script setup lang="ts">
import { cronExpr, useRoutines } from '~/api/routines'
import { errMsg } from '~/api/shared'
import { BRIEFING_NAME, buildBriefingPrompt, isBriefingJob } from '~/utils/briefing'
import { browserTimezone } from '~/utils/reminderParse'
import { carryPromptQuery } from '~/utils/chatAction'

definePageMeta({ layout: 'blank' })
useHead({ title: 'Welcome' })

const conn = useConnection()
const route = useRoute()
const toast = useToast()
const { rpc } = useMoltis()
const routines = useRoutines()
const done = useLocalStorage('moltis-tour-done', false)

const name = computed(() => conn.identity.name || 'Moltis')
const timezone = browserTimezone()

type Step = 'hello' | 'work' | 'help' | 'sunday' | 'tone' | 'briefing'
const order: Step[] = ['hello', 'work', 'help', 'sunday', 'tone', 'briefing']
const step = ref<Step>('hello')
const stepIndex = computed(() => order.indexOf(step.value))
const questionNumber = computed(() => Math.max(0, stepIndex.value))

const answers = reactive({ work: '', help: '', sunday: '', tone: '' })
const tones = [
  { id: 'warm', label: 'Warm', hint: 'encouraging, personable', line: 'Be warm, encouraging and personable.' },
  { id: 'concise', label: 'Concise', hint: 'short, no filler', line: 'Keep answers concise and direct; short sentences, no filler.' },
  { id: 'direct', label: 'Direct', hint: 'lead with the answer', line: 'Be direct and practical; lead with the answer.' },
]
const briefing = reactive({ enabled: true, time: '09:00', city: '' })
const saving = ref(false)

function next() {
  if (saving.value) return
  if (stepIndex.value < order.length - 1) {
    step.value = order[stepIndex.value + 1]!
    return
  }
  void finish()
}

function skipStep() {
  if (saving.value) return
  if (stepIndex.value >= order.length - 1) {
    void finish({ skipBriefing: true })
    return
  }
  step.value = order[stepIndex.value + 1]!
}

function mergeBlock(existing: string, start: string, end: string, content: string): string {
  const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`${escaped(start)}[\\s\\S]*?${escaped(end)}`)
  if (re.test(existing)) return existing.replace(re, content)
  const base = existing.trimEnd()
  return base ? `${base}\n\n${content}` : content
}

function memorySection(): string | null {
  const lines: string[] = []
  if (answers.work.trim()) lines.push(`- Work: ${answers.work.trim()}`)
  if (answers.help.trim()) lines.push(`- Wants help with: ${answers.help.trim()}`)
  if (answers.sunday.trim()) lines.push(`- Typical Sunday / interests: ${answers.sunday.trim()}`)
  const tone = tones.find((t) => t.id === answers.tone)
  if (tone) lines.push(`- Preferred tone: ${tone.label.toLowerCase()}`)
  if (!lines.length) return null
  return `<!-- onboarding:start -->\n## About me\n${lines.join('\n')}\n<!-- onboarding:end -->`
}

function withTone(existing: string): string | null {
  const tone = tones.find((t) => t.id === answers.tone)
  if (!tone) return null
  const block = `<!-- tone:start -->\n${tone.line}\n<!-- tone:end -->`
  return mergeBlock(existing || '', '<!-- tone:start -->', '<!-- tone:end -->', block)
}

async function finish(opts: { skipBriefing?: boolean } = {}) {
  if (saving.value) return
  saving.value = true
  let savedMemory = false
  try {
    const section = memorySection()
    if (section) {
      let existing = ''
      try {
        const file = await rpc<{ content?: string }>('agents.files.get', { agent_id: 'main', path: 'MEMORY.md' })
        existing = file?.content || ''
      } catch { /* first time: no MEMORY.md yet */ }
      try {
        const merged = existing.trim() ? mergeBlock(existing, '<!-- onboarding:start -->', '<!-- onboarding:end -->', section) : `# Memory\n\n${section}`
        await rpc('agents.files.set', { agent_id: 'main', path: 'MEMORY.md', content: merged })
        savedMemory = true
        try { await rpc('chat.prompt_memory.refresh', {}) } catch { /* older servers reload on next turn */ }
      } catch (e) {
        toast.error("Couldn't save to memory", errMsg(e))
      }
    }

    if (answers.tone) {
      try {
        let soul = ''
        try {
          const id = await rpc<{ soul?: string }>('agents.identity.get', { agent_id: 'main' })
          soul = id?.soul || ''
        } catch { /* no identity yet */ }
        const merged = withTone(soul)
        if (merged !== null) await rpc('agents.identity.update_soul', { agent_id: 'main', soul: merged })
      } catch (e) {
        toast.error("Couldn't save your tone preference", errMsg(e))
      }
    }

    if (!opts.skipBriefing && briefing.enabled) {
      try {
        if (!/^\d{2}:\d{2}$/.test(briefing.time)) briefing.time = '09:00'
        const schedule = { kind: 'cron' as const, expr: cronExpr('daily', briefing.time), tz: timezone }
        const prompt = buildBriefingPrompt(briefing.city)
        const existing = routines.jobs.value.find(isBriefingJob)
        if (existing) {
          await routines.update(existing.id, {
            name: BRIEFING_NAME,
            schedule,
            payload: { kind: 'agentTurn', message: prompt, ...(existing.payload.model ? { model: existing.payload.model } : {}), deliver: false },
            enabled: true,
          })
        } else {
          await routines.createForChat({
            name: BRIEFING_NAME,
            schedule,
            prompt,
            originSessionKey: 'main',
            deliverToOrigin: false,
            sandbox: { enabled: false, image: null },
          })
        }
        toast.success('Morning briefing set', `Every day at ${briefing.time} (${timezone})`)
      } catch (e) {
        toast.error("Couldn't create the morning briefing", errMsg(e))
      }
    }

    if (savedMemory) toast.success('Saved to memory', 'You can change or forget this anytime.')
    done.value = true
    await navigateTo({ path: '/', query: carryPromptQuery(route.query) }, { replace: true })
  } finally {
    saving.value = false
  }
}

async function skipAll() {
  done.value = true
  await navigateTo({ path: '/', query: carryPromptQuery(route.query) }, { replace: true })
}
</script>

<template>
  <div class="flex min-h-full flex-col px-5 pt-4 pb-6">
    <header class="mx-auto flex w-full max-w-md items-center gap-2">
      <ol v-if="step !== 'hello'" class="flex gap-1.5" aria-label="Setup progress">
        <li
          v-for="(s, i) in order.slice(1)"
          :key="s"
          :aria-current="i === stepIndex - 1 ? 'step' : undefined"
          :class="['h-1.5 rounded-pill transition-[width,background-color] duration-500 ease-[var(--ease-spring)]', i === stepIndex - 1 ? 'w-7 bg-accent' : i < stepIndex - 1 ? 'w-3 bg-accent/50' : 'w-3 bg-line-strong']"
        />
      </ol>
      <button
        v-if="step !== 'hello'"
        type="button"
        class="press ml-auto rounded-pill px-2.5 py-1.5 text-[13px] text-faint transition-colors hover:bg-surface-2 hover:text-fg"
        @click="skipStep"
      >
        Skip
      </button>
    </header>

    <div class="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-6">
      <Transition name="rise" mode="out-in">
        <form v-if="step === 'hello'" key="hello" class="flex flex-col gap-4" @submit.prevent="next">
          <UiOrb state="speaking" :size="96" />
          <span class="text-[13px] font-semibold tracking-[0.08em] text-accent uppercase">Welcome</span>
          <h1 class="text-[2rem] leading-[1.08] font-semibold tracking-[-0.03em] text-fg">Let’s get to know each other.</h1>
          <p class="text-[15.5px] leading-relaxed text-muted">Three quick questions so {{ name }} can be more useful from the first chat. Every question is optional.</p>
          <p class="rounded-2xl border border-line bg-surface/70 p-3.5 text-[12.5px] leading-relaxed text-muted">
            Your answers stay on your server and are saved to your assistant’s long-term memory (MEMORY.md). You can skip any question, and change or delete what’s remembered later.
          </p>
          <div class="mt-2 flex flex-wrap gap-2">
            <UiButton type="submit" variant="solid" size="lg" icon-right="lucide:arrow-right" autofocus>Get started</UiButton>
            <UiButton variant="ghost" size="lg" @click="skipAll">Skip setup</UiButton>
          </div>
        </form>

        <form v-else-if="step === 'work'" key="work" class="flex flex-col gap-4" @submit.prevent="next">
          <span class="text-[13px] font-semibold tracking-[0.08em] text-accent uppercase">{{ questionNumber }} of 4 · About you</span>
          <h1 class="text-[1.8rem] leading-[1.1] font-semibold tracking-[-0.03em] text-fg">What do you do?</h1>
          <p class="text-[15px] leading-relaxed text-muted">Work, study, a project or a role — a sentence is plenty.</p>
          <UiTextarea
            v-model="answers.work"
            :rows="3"
            autoresize
            autofocus
            placeholder="e.g. I run a small design studio and build web apps."
            aria-label="What do you do"
            @keydown.meta.enter.prevent="next"
            @keydown.ctrl.enter.prevent="next"
          />
          <div class="mt-2 flex items-center justify-between gap-2">
            <UiButton variant="ghost" @click="skipStep">Skip</UiButton>
            <UiButton type="submit" variant="solid" size="lg" icon-right="lucide:arrow-right">Continue</UiButton>
          </div>
        </form>

        <form v-else-if="step === 'help'" key="help" class="flex flex-col gap-4" @submit.prevent="next">
          <span class="text-[13px] font-semibold tracking-[0.08em] text-accent uppercase">{{ questionNumber }} of 4 · Your days</span>
          <h1 class="text-[1.8rem] leading-[1.1] font-semibold tracking-[-0.03em] text-fg">What would you like help with?</h1>
          <p class="text-[15px] leading-relaxed text-muted">Planning, writing, coding, remembering, decisions — whatever takes up space in your head.</p>
          <UiTextarea
            v-model="answers.help"
            :rows="3"
            autoresize
            autofocus
            placeholder="e.g. Keeping track of chores, drafting emails, planning my week."
            aria-label="What would you like help with"
            @keydown.meta.enter.prevent="next"
            @keydown.ctrl.enter.prevent="next"
          />
          <div class="mt-2 flex items-center justify-between gap-2">
            <UiButton variant="ghost" @click="skipStep">Skip</UiButton>
            <UiButton type="submit" variant="solid" size="lg" icon-right="lucide:arrow-right">Continue</UiButton>
          </div>
        </form>

        <form v-else-if="step === 'sunday'" key="sunday" class="flex flex-col gap-4" @submit.prevent="next">
          <span class="text-[13px] font-semibold tracking-[0.08em] text-accent uppercase">{{ questionNumber }} of 4 · Off the clock</span>
          <h1 class="text-[1.8rem] leading-[1.1] font-semibold tracking-[-0.03em] text-fg">What does a typical Sunday look like?</h1>
          <p class="text-[15px] leading-relaxed text-muted">Interests, rituals, people, places — the things that make your week yours.</p>
          <UiTextarea
            v-model="answers.sunday"
            :rows="3"
            autoresize
            autofocus
            placeholder="e.g. Slow breakfast, a long walk, and cooking something new."
            aria-label="What does a typical Sunday look like"
            @keydown.meta.enter.prevent="next"
            @keydown.ctrl.enter.prevent="next"
          />
          <div class="mt-2 flex items-center justify-between gap-2">
            <UiButton variant="ghost" @click="skipStep">Skip</UiButton>
            <UiButton type="submit" variant="solid" size="lg" icon-right="lucide:arrow-right">Continue</UiButton>
          </div>
        </form>

        <form v-else-if="step === 'tone'" key="tone" class="flex flex-col gap-4" @submit.prevent="next">
          <span class="text-[13px] font-semibold tracking-[0.08em] text-accent uppercase">{{ questionNumber }} of 4 · How I sound</span>
          <h1 class="text-[1.8rem] leading-[1.1] font-semibold tracking-[-0.03em] text-fg">What tone feels right?</h1>
          <p class="text-[15px] leading-relaxed text-muted">Pick one, or keep the default — you can change this later.</p>
          <div class="grid gap-2" role="radiogroup" aria-label="Preferred tone">
            <button
              v-for="t in tones"
              :key="t.id"
              type="button"
              role="radio"
              :aria-checked="answers.tone === t.id"
              :class="[
                'press flex min-h-12 items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition-colors',
                answers.tone === t.id ? 'border-accent bg-accent-soft text-fg' : 'border-line bg-surface/60 text-muted hover:border-line-strong hover:text-fg',
              ]"
              @click="answers.tone = t.id"
            >
              <span class="text-[15px] font-medium">{{ t.label }}</span>
              <span class="text-[12px] text-faint">{{ t.hint }}</span>
            </button>
            <button
              type="button"
              role="radio"
              :aria-checked="answers.tone === ''"
              :class="[
                'press flex min-h-12 items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition-colors',
                answers.tone === '' ? 'border-accent bg-accent-soft text-fg' : 'border-line bg-surface/60 text-muted hover:border-line-strong hover:text-fg',
              ]"
              @click="answers.tone = ''"
            >
              <span class="text-[15px] font-medium">Keep current</span>
              <span class="text-[12px] text-faint">leave my assistant’s voice alone</span>
            </button>
          </div>
          <div class="mt-2 flex items-center justify-between gap-2">
            <UiButton variant="ghost" @click="skipStep">Skip</UiButton>
            <UiButton type="submit" variant="solid" size="lg" icon-right="lucide:arrow-right">Continue</UiButton>
          </div>
        </form>

        <form v-else key="briefing" class="flex flex-col gap-4" @submit.prevent="finish()">
          <span class="text-[13px] font-semibold tracking-[0.08em] text-accent uppercase">Final step</span>
          <h1 class="text-[1.8rem] leading-[1.1] font-semibold tracking-[-0.03em] text-fg">A calm start to the day?</h1>
          <p class="text-[15px] leading-relaxed text-muted">A short daily briefing from your memory and open reminders. No calendar required.</p>
          <div class="flex flex-col gap-3 rounded-2xl border border-line bg-surface/70 p-4">
            <UiSwitch v-model="briefing.enabled" label="Set up a morning briefing" description="Runs every day in its own routine chat and shows a summary on Launchpad." />
            <div v-if="briefing.enabled" class="grid gap-3 sm:grid-cols-2">
              <UiField label="Every day at">
                <UiInput v-model="briefing.time" type="time" aria-label="Briefing time" />
              </UiField>
              <UiField label="Timezone">
                <UiInput :model-value="timezone" disabled aria-label="Briefing timezone" />
              </UiField>
              <UiField label="City for weather" hint="Optional" class="sm:col-span-2">
                <UiInput v-model="briefing.city" placeholder="e.g. Limassol" aria-label="City for weather" />
              </UiField>
            </div>
          </div>
          <div class="mt-2 flex flex-wrap items-center justify-between gap-2">
            <UiButton variant="ghost" :disabled="saving" @click="finish({ skipBriefing: true })">Not now</UiButton>
            <UiButton type="submit" variant="solid" size="lg" icon="lucide:check" :loading="saving">Finish</UiButton>
          </div>
        </form>
      </Transition>
    </div>
  </div>
</template>
