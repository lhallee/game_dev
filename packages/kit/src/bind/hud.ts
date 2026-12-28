import type { Boss } from '@gf/ai'
import { Enemy } from '@gf/ai'
import { Combatant, Fighter } from '@gf/combat'
import { type Entity, type Game, hypot, Name, Order, Player, Transform, tune } from '@gf/core'
import { Caster, SpellHand } from '@gf/magic'
import { Motor } from '@gf/movement'
import type { AbilitySlot, CompassMarker, EnemyPlate, StatusEffect, WorldPoint } from '@gf/ui'
import { Vector3 } from 'three'
import { entityOf } from '../who.ts'
import { bearing, compass, Every, Live } from './live.ts'

export const hudTuning = tune('kit.hud', {
  /** How far away an enemy's health bar still shows, in meters. */
  plates: 32,
  /** Seconds a bar stays after its owner was last hurt. */
  plateTime: 6,
  /** Seconds without a hit before a combo ends. */
  comboTime: 2.6,
  /** Hits needed for each style rank, best last. */
  rankC: 6,
  rankB: 14,
  rankA: 26,
  rankS: 42,
  rankSS: 70,
  /** Seconds after the last blow that a fight still counts as going on. */
  calm: 5,
})

/** A spot above someone's head that moves with them. */
class Above implements WorldPoint {
  x = 0
  y = 0
  z = 0
  follow(game: Game, e: Entity, lift = 0.35) {
    const t = game.world.get(e, Transform)
    if (!t) return this
    const height = game.world.get(e, Combatant)?.height ?? game.world.get(e, Motor)?.height ?? 1.8
    this.x = t.viewPosition.x
    this.y = t.viewPosition.y + height + lift
    this.z = t.viewPosition.z
    return this
  }
}

/** Keeps everything on screen during play in step with the game. */
export function bindHud(game: Game): () => void {
  const { world, events } = game
  const ui = game.service('ui')
  const { hud } = ui
  const story = game.maybe('story')
  const rpg = game.maybe('rpg')
  const magic = game.maybe('magic')
  const ai = game.maybe('ai')
  const combat = game.maybe('combat')
  const camera = game.maybe('camera')
  const offs: (() => void)[] = []
  const on: typeof events.on = (name, fn) => {
    const off = events.on(name, fn)
    offs.push(off)
    return off
  }

  const health = new Live(hud.health)
  const resources = new Live(hud.resources)
  const level = new Live(hud.level)
  const abilities = new Live(hud.abilities)
  const statuses = new Live(hud.statuses)
  const plates = new Live(hud.plates)
  const boss = new Live(hud.boss)
  const markers = new Live(hud.markers)
  const waypoints = new Live(hud.waypoints)
  const objectives = new Live(hud.objectives)
  const prompt = new Live(hud.prompt)
  const reticle = new Live(hud.reticle)
  const slow = new Every(0.12)
  const slower = new Every(0.4, 0.05)

  const heads = new Map<Entity, Above>()
  const headOf = (e: Entity) => {
    let h = heads.get(e)
    if (!h) heads.set(e, (h = new Above()))
    return h.follow(game, e)
  }
  /** When each enemy was last hurt, or last went for the player, in game seconds. */
  const noticed = new Map<Entity, number>()
  const combo = { hits: 0, damage: 0, at: Number.NEGATIVE_INFINITY, moves: new Set<string>() }
  let lastBlow = Number.NEGATIVE_INFINITY
  let line = { until: 0, playing: false }
  let refusedAt = -1

  const player = () => world.first(Player, Transform)
  const enemyOf = (e: Entity) => {
    const me = player()
    return me !== undefined && e !== me && (combat?.hostile(me, e) ?? true)
  }
  const nameOf = (e: Entity) => world.get(e, Name)?.name || ''

  // --- things that happen ---

  on('combat:hit', (h) => {
    // Beating everyone with a command is no achievement.
    if (h.spec.tags.includes('console')) return
    const me = player()
    const now = game.time.elapsed
    if (h.attacker === me && h.target !== me) {
      lastBlow = now
      noticed.set(h.target, now)
      if (h.result === 'hit' || h.damage > 0) {
        combo.hits++
        combo.damage += h.damage
        combo.at = now
        combo.moves.add(world.get(h.attacker as Entity, Fighter)?.attack?.move.id ?? h.spec.element)
      }
      const dead = world.get(h.target, Combatant)?.dead
      hud.hit.emit(h.result === 'blocked' || h.result === 'parried' ? 'blocked' : dead ? 'kill' : h.critical ? 'critical' : 'hit')
      if (h.damage > 0 && ui.settings.on('gameplay.damageNumbers')) {
        const affinity = world.get(h.target, Combatant)?.affinity[h.spec.element] ?? 1
        hud.damage.emit({
          at: { x: h.at.x, y: h.at.y + 0.3, z: h.at.z },
          amount: Math.max(1, Math.round(h.damage)),
          kind: h.critical ? 'critical' : affinity > 1.05 ? 'weak' : affinity < 0.95 ? 'resisted' : 'normal',
          element: h.spec.element,
        })
      }
    } else if (h.target === me) {
      lastBlow = now
      if (h.attacker !== null) noticed.set(h.attacker, now)
      if (h.damage > 0) {
        // Being hit costs style, so staying clean pays.
        combo.hits = Math.floor(combo.hits * 0.5)
        const from = h.attacker === null ? null : world.get(h.attacker, Transform)?.position
        const p = world.need(me as Entity, Transform).position
        const yaw = camera?.yaw ?? 0
        hud.hurt.emit({
          amount: h.damage,
          direction: from ? compass(bearing(from.x - p.x, from.z - p.z) + (yaw * 180) / Math.PI) : undefined,
        })
      }
    }
  })
  on('combat:heal', ({ entity, amount }) => {
    if (entity !== player() || amount < 1) return
    hud.damage.emit({ at: { ...headOf(entity) }, amount: Math.round(amount), kind: 'heal' })
  })
  on('combat:warning', ({ target, attacker }) => {
    if (target === player()) noticed.set(attacker, game.time.elapsed)
  })
  on('magic:refuse', ({ entity, why }) => {
    if (entity === player() && why === 'mana') refusedAt = game.time.elapsed
  })

  if (story) {
    on('story:place', ({ place, change }) => {
      if (change === 'leave') return
      const p = story.content.find('place', place)
      if (!p || p.kind === 'road') return
      const name = story.nameOf(place, 'place')
      if (change === 'enter') hud.area.emit({ name, detail: change === 'enter' && p.about ? undefined : p.about })
      else if (!p.known) hud.toast.emit({ icon: 'pin', title: name, detail: ui.t('toast.discovered'), tone: 'info' })
    })
    on('story:quest', ({ change, view }) => {
      const title = view.name
      if (change === 'started') hud.toast.emit({ icon: 'quest', title, detail: ui.t('toast.questStarted'), tone: 'quest' })
      if (change === 'done') hud.toast.emit({ icon: 'check', title, detail: ui.t('toast.questDone'), tone: 'good' })
      if (change === 'failed') hud.toast.emit({ icon: 'cross', title, detail: ui.t('toast.questFailed'), tone: 'bad' })
      objectives.touch()
    })
    on('story:codex', ({ title }) => hud.toast.emit({ icon: 'book', title, detail: ui.t('toast.codex'), tone: 'info' }))
    on('story:achievement', ({ name }) => hud.toast.emit({ icon: 'trophy', title: name, detail: ui.t('toast.achievement'), tone: 'good' }))
    on('story:refused', ({ because }) => hud.toast.emit({ icon: 'lock', title: because, tone: 'bad', seconds: 2 }))
    on('story:line', ({ line: l, how }) => {
      // Conversations and scenes show their own lines. This is for everyone who speaks in passing.
      if (how !== 'bark') return
      const who = entityOf(game, l.who)
      const p = player()
      let direction: number | undefined
      if (who !== undefined && p !== undefined) {
        const [a, b] = [world.need(who, Transform).position, world.need(p, Transform).position]
        direction = compass(bearing(a.x - b.x, a.z - b.z) + ((camera?.yaw ?? 0) * 180) / Math.PI)
      }
      hud.subtitle.value = { speaker: l.name || undefined, text: l.text, direction }
      line = { until: game.time.realElapsed + Math.max(1.6, l.seconds + 0.6), playing: true }
    })
  }
  if (rpg) {
    on('rpg:loot', ({ drops, taken }) => {
      if (taken) for (const d of drops) itemToast(d.item, d.count)
    })
    on('rpg:level', ({ character, level: n, points }) => {
      if (character !== 'you') return
      hud.toast.emit({
        icon: 'star',
        title: ui.t('toast.level', { level: n }),
        detail: points > 0 ? ui.t('toast.points', { points }) : undefined,
        tone: 'level',
      })
    })
    on('rpg:recipe', ({ recipe }) => {
      const r = story?.content.find('recipe', recipe)
      const makes = r && story ? story.nameOf(typeof r.makes === 'string' ? r.makes : r.makes.id, 'item') : recipe
      hud.toast.emit({ icon: 'scroll', title: r?.name ?? makes, detail: ui.t('toast.recipe'), tone: 'info' })
    })
    on('rpg:full', () => hud.toast.emit({ icon: 'bag', title: ui.t('toast.full'), tone: 'bad' }))
  }
  function itemToast(item: string, count: number) {
    if (!story || !rpg) return
    const def = story.content.find('item', item)
    hud.toast.emit({
      icon: def?.icon ?? iconForKind(def?.kind ?? 'material'),
      title: story.nameOf(item, 'item'),
      count: count > 1 ? count : undefined,
      tone: 'item',
      rarity: rarityRank(def?.rarity),
    })
  }

  // --- things that are ---

  const offFrame = game.system('update', Order.update.ui - 20, 'kit:hud', (dt) => {
    const me = player()
    if (me === undefined) return
    const now = game.time.elapsed
    const body = world.get(me, Combatant)
    const caster = world.get(me, Caster)

    if (body) {
      const shield = Math.round(rpg?.statusesOf(me).shield ?? 0)
      health.set(`${Math.ceil(body.hp)}/${Math.round(body.maxHp)}+${shield}`, () => ({
        value: Math.max(0, body.hp),
        max: body.maxHp,
        shield: shield || undefined,
      }))
    }
    const mana = caster && caster.maxMana > 0 ? caster : null
    resources.set(mana ? `${mana.mana.toFixed(1)}/${mana.maxMana}/${refusedAt}` : '', () =>
      mana
        ? [
            {
              id: 'mana',
              label: 'hud.mana',
              tone: 'mana',
              value: mana.mana,
              max: mana.maxMana,
              refused: refusedAt > now - 0.5 ? refusedAt : undefined,
            },
          ]
        : [],
    )
    if (rpg) {
      const { levels } = rpg.hero
      level.set(`${levels.level}:${levels.progress.toFixed(3)}`, () => ({ level: levels.level, progress: levels.progress }))
    }

    // The heading turns every frame while looking around. A tenth of a degree is finer than anyone can see.
    if (camera) hud.heading.value = Math.round(compass((-camera.yaw * 180) / Math.PI) * 10) / 10

    spells(me)
    const inFight = now - lastBlow < hudTuning.calm || (ai?.fights.some((f) => f.state === 'fighting') ?? false)
    hud.combat.value = inFight

    if (combo.hits > 0 && now - combo.at > hudTuning.comboTime) {
      combo.hits = combo.damage = 0
      combo.moves.clear()
    }
    comboView()

    const locked = camera?.locked ?? null
    if (locked !== null && world.has(locked, Transform)) {
      const at = headOf(locked)
      at.y -= 0.35 + (world.get(locked, Combatant)?.height ?? 1.8) * 0.4
      hud.lockOn.value ??= { at }
      if (hud.lockOn.value.at !== at) hud.lockOn.value = { at }
    } else hud.lockOn.value = null

    if (line.playing && game.time.realElapsed > line.until) {
      hud.subtitle.value = null
      line.playing = false
    }
    interaction()
    if (slow.due(dt)) {
      platesNow(me, now)
      bossNow()
      statusNow(me)
      aimNow(me)
    }
    for (const e of plated) headOf(e)
    if (slower.due(dt)) {
      questNow(me)
      if (heads.size > 200) for (const e of heads.keys()) if (!world.exists(e)) heads.delete(e)
      if (noticed.size > 200) for (const [e, t] of noticed) if (now - t > 30) noticed.delete(e)
    }
  })
  offs.push(offFrame)

  function spells(me: Entity) {
    if (!magic) return
    const hand = world.get(me, SpellHand)
    const caster = world.get(me, Caster)
    if (!hand || !caster) return
    const slots = hand.slots.map((id, i) => ({ id, action: `spell${i + 1}` }))
    if (hand.ultimate && !hand.slots.includes(hand.ultimate)) slots.push({ id: hand.ultimate, action: 'ultimate' })
    const key = slots
      .map(({ id }) => {
        const s = id && magic.book.get(id)
        if (!s) return '-'
        const why = magic.why(me, id)
        return `${id}:${(caster.cooldowns.get(id) ?? 0).toFixed(2)}:${why === 'mana' ? 1 : 0}:${caster.casting?.spell === id ? 1 : 0}:${magic.chargesLeft(me, s)}`
      })
      .join('|')
    abilities.set(key, () =>
      slots.map(({ id, action }): AbilitySlot => {
        const s = id ? magic.book.get(id) : undefined
        if (!s) return { id: '', action, name: '', icon: 'spark', cooldown: 0, cooldownMax: 0, empty: true }
        const most = s.cost.charges ?? 1
        return {
          id,
          action,
          name: s.name,
          icon: s.element,
          element: s.element,
          cooldown: caster.cooldowns.get(id) ?? 0,
          cooldownMax: s.cost.cooldown ?? 0,
          charges: most > 1 ? magic.chargesLeft(me, s) : undefined,
          maxCharges: most > 1 ? most : undefined,
          poor: magic.why(me, id) === 'mana',
          active: caster.casting?.spell === id,
          major: s.tier === 3,
        }
      }),
    )
    if (hud.selected.peek() !== hand.selected) hud.selected.value = hand.selected
  }

  let comboKey = ''
  function comboView() {
    // Repeating one move builds hits but not style.
    const style = combo.hits * Math.min(1.3, 0.55 + combo.moves.size * 0.15)
    const steps = [0, hudTuning.rankC, hudTuning.rankB, hudTuning.rankA, hudTuning.rankS, hudTuning.rankSS]
    let rank = 0
    while (rank < 5 && style >= steps[rank + 1]) rank++
    const key = combo.hits < 2 ? '' : `${combo.hits}:${rank}`
    if (key === comboKey) return
    comboKey = key
    hud.combo.value = !key
      ? null
      : {
          hits: combo.hits,
          damage: Math.round(combo.damage),
          rank: ['D', 'C', 'B', 'A', 'S', 'SS'][rank],
          progress: rank === 5 ? 1 : (style - steps[rank]) / (steps[rank + 1] - steps[rank]),
        }
  }

  const plated = new Set<Entity>()
  function platesNow(me: Entity, now: number) {
    const always = ui.settings.text('gameplay.enemyHealth')
    const at = world.need(me, Transform).position
    plated.clear()
    const bosses = new Set(ai?.fights.flatMap((f) => (f.state === 'fighting' ? f.bosses.map((b: Boss) => b.mind.entity) : [])))
    const near = always === 'never' ? [] : (combat?.near(at, hudTuning.plates) ?? [])
    for (const e of near) {
      if (plated.size >= 12) break
      const c = world.get(e, Combatant)
      if (!c || c.dead || bosses.has(e) || !enemyOf(e)) continue
      const lately = now - (noticed.get(e) ?? Number.NEGATIVE_INFINITY) < hudTuning.plateTime
      if (always === 'always' || lately || camera?.locked === e) plated.add(e)
    }
    const threats = new Set(combat?.threats(me).map((t) => t.attacker))
    const list = [...plated]
    const key = list
      .map((e) => {
        const c = world.need(e, Combatant)
        return `${e}:${Math.ceil(c.hp)}:${Math.round((c.poise / Math.max(1, c.maxPoise)) * 20)}:${c.staggered > 0 ? 1 : 0}:${threats.has(e) ? 1 : 0}`
      })
      .join('|')
    plates.set(key, () =>
      list.map((e): EnemyPlate => {
        const c = world.need(e, Combatant)
        const kind = world.get(e, Enemy)
        return {
          id: e,
          at: headOf(e),
          name: nameOf(e),
          hp: Math.max(0, c.hp),
          maxHp: c.maxHp,
          level: rpg && kind && kind.level > 0 ? kind.level : undefined,
          poise: c.maxPoise > 0 ? c.poise / c.maxPoise : undefined,
          staggered: c.staggered > 0,
          statuses: rpg ? statusList(e).slice(0, 4) : undefined,
          threat: threats.has(e),
        }
      }),
    )
  }

  function bossNow() {
    const fight = ai?.fights.find((f) => f.state === 'fighting' || f.state === 'ending')
    const live = fight?.bosses.filter((b: Boss) => world.exists(b.mind.entity)) ?? []
    const key = live
      .map((b: Boss) => {
        const c = world.get(b.mind.entity, Combatant)
        return c
          ? `${b.def.id}:${Math.ceil(c.hp)}:${b.phase}:${Math.round((c.poise / Math.max(1, c.maxPoise)) * 40)}:${b.down ? 1 : 0}`
          : ''
      })
      .join('|')
    boss.set(key, () => {
      const lead = live[0]
      if (!lead) return null
      const all = live.map((b: Boss) => world.need(b.mind.entity, Combatant))
      const c = all[0]
      return {
        id: lead.def.id,
        name: live.map((b: Boss) => b.def.name).join(', '),
        title: lead.def.title,
        hp: all.reduce((n, x) => n + Math.max(0, x.hp), 0),
        maxHp: all.reduce((n, x) => n + x.maxHp, 0),
        phase: lead.phase + 1,
        phases: lead.def.phases.length,
        stagger: c.maxPoise > 0 ? 1 - c.poise / c.maxPoise : undefined,
        staggered: lead.down,
        statuses: rpg ? statusList(lead.mind.entity).slice(0, 5) : undefined,
      }
    })
  }

  function statusList(e: Entity): StatusEffect[] {
    if (!rpg) return []
    return rpg
      .statusesOf(e)
      .view()
      .map((s) => ({
        id: s.id,
        name: s.name,
        icon: iconForStatus(s.id, s.element),
        kind: s.kind,
        left: s.left > 0 ? s.left : undefined,
        duration: s.seconds,
        stacks: s.stacks > 1 ? s.stacks : undefined,
        buildup: s.left > 0 ? undefined : s.buildup,
      }))
  }
  function statusNow(me: Entity) {
    const list = statusList(me)
    statuses.set(
      list.map((s) => `${s.id}:${(s.left ?? 0).toFixed(1)}:${s.stacks ?? 1}:${(s.buildup ?? 0).toFixed(2)}`).join('|'),
      () => list,
    )
  }

  const ray = new Vector3()
  function aimNow(me: Entity) {
    if (!camera) return
    const fighter = world.get(me, Fighter)
    const weapon = fighter?.weapons[fighter.weapon] ?? ''
    const spell = world.get(me, Caster)?.casting
    const bow = weapon === 'bow'
    let on: 'nothing' | 'enemy' | 'blocked' = 'nothing'
    const hit = game.maybe('physics')?.raycast(camera.steady.position, camera.forward(ray), 90, { ignore: me })
    if (hit?.entity != null && world.has(hit.entity, Combatant) && enemyOf(hit.entity)) on = 'enemy'
    const charge = spell ? Math.min(1, spell.time / 1.2) : 0
    const kind = spell ? 'circle' : bow ? 'bow' : camera.aiming ? 'cross' : camera.locked !== null ? 'none' : 'dot'
    reticle.set(`${kind}:${on}:${charge.toFixed(2)}`, () => ({ kind, on, spread: spell ? 0.4 : 0, charge }))
  }

  function interaction() {
    const f = story && !story.busy ? story.interaction.focus : null
    prompt.set(f ? `${f.entity}:${f.label}:${f.blocked ?? ''}:${f.held.toFixed(2)}` : '', () =>
      f
        ? {
            action: 'interact',
            label: f.label,
            hold: f.needsHold ? f.held : undefined,
            locked: f.blocked ?? undefined,
            at: { x: f.x, y: f.y, z: f.z },
          }
        : null,
    )
  }

  function questNow(me: Entity) {
    if (!story) return
    const p = world.need(me, Transform).position
    const show = ui.settings.on('gameplay.objectives')
    const tracked = show && story.quests.tracked ? story.quests.view(story.quests.tracked) : null
    objectives.set(tracked ? `${tracked.id}:${tracked.stage}:${tracked.objectives.map((o) => `${o.have}${o.done}`).join()}` : '', () =>
      tracked
        ? [
            {
              id: tracked.id,
              quest: tracked.name,
              steps: tracked.objectives.map((o) => ({
                id: o.id,
                text: o.text,
                done: o.done,
                optional: o.optional || undefined,
                count: o.need > 1 ? o.have : undefined,
                total: o.need > 1 ? o.need : undefined,
              })),
            },
          ]
        : [],
    )

    const marks: CompassMarker[] = []
    const spots = story.quests.markers('tracked')
    for (const m of spots) {
      const [dx, dz] = [m.x - p.x, m.z - p.z]
      const meters = Math.max(0, hypot(dx, dz) - m.radius)
      marks.push({ id: `q:${m.objective}`, icon: 'quest', bearing: compass(bearing(dx, dz)), meters, kind: 'quest', label: m.text })
    }
    for (const id of story.places.found) {
      const place = story.content.find('place', id)
      if (!place || place.kind === 'road' || place.within) continue
      const at = story.places.positionOf(id)
      const [dx, dz] = [at.x - p.x, at.z - p.z]
      const far = hypot(dx, dz)
      if (far < place.radius || far > 1500) continue
      marks.push({
        id: `p:${id}`,
        icon: iconForPlace(place.kind),
        bearing: compass(bearing(dx, dz)),
        meters: far,
        kind: 'place',
        label: story.nameOf(id, 'place'),
      })
    }
    const pin = ui.map.markers.peek().find((m) => m.kind === 'waypoint')
    if (pin) {
      const [dx, dz] = [pin.x - p.x, pin.z - p.z]
      marks.push({ id: 'waypoint', icon: 'pin', bearing: compass(bearing(dx, dz)), meters: hypot(dx, dz), kind: 'waypoint' })
    }
    markers.set(marks.map((m) => `${m.id}:${m.bearing.toFixed(0)}:${Math.round((m.meters ?? 0) / 5)}`).join('|'), () => marks)

    const land = game.maybe('land')
    // Whoever is there already doesn't need to be shown the way, least of all across the middle of a fight.
    const ways = spots.filter((m) => m.radius < 60 && (m.radius === 0 || hypot(m.x - p.x, m.z - p.z) > m.radius))
    waypoints.set(ways.map((m) => `${m.objective}:${m.x.toFixed(0)}:${m.z.toFixed(0)}`).join('|'), () =>
      ways.map((m) => ({
        id: m.objective,
        at: { x: m.x, y: (land?.heightAt(m.x, m.z) ?? p.y) + 2.4, z: m.z },
        icon: 'quest',
        label: m.text,
        kind: 'quest' as const,
      })),
    )
  }

  return () => {
    for (const off of offs) off()
  }
}

const rarities = ['common', 'uncommon', 'rare', 'epic', 'legendary']
export const rarityRank = (r: string | undefined) => Math.max(0, rarities.indexOf(r ?? 'common'))

const kindIcons: Record<string, string> = {
  weapon: 'sword',
  armor: 'armor',
  trinket: 'ring',
  consumable: 'potion',
  material: 'ore',
  gem: 'gem',
  key: 'key',
  ammo: 'arrow',
  tool: 'pickaxe',
  book: 'book',
}
export const iconForKind = (kind: string) => kindIcons[kind] ?? 'bag'

const statusIcons: Record<string, string> = {
  burn: 'fire',
  chill: 'frost',
  frozen: 'frost',
  freeze: 'frost',
  shock: 'lightning',
  soaked: 'water',
  wet: 'water',
  poison: 'poison',
  bleed: 'bleed',
  stun: 'stun',
  slow: 'slow',
  haste: 'haste',
  rooted: 'nature',
  curse: 'curse',
  blessed: 'bless',
}
export const iconForStatus = (id: string, element: string | null) => statusIcons[id] ?? element ?? 'spiral'

const placeIcons: Record<string, string> = {
  settlement: 'town',
  building: 'home',
  landmark: 'tower',
  wild: 'nature',
  camp: 'camp',
  dungeon: 'cave',
  arena: 'skull',
}
export const iconForPlace = (kind: string | undefined) => placeIcons[kind ?? ''] ?? 'pin'
