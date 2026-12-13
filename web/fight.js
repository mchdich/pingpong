import { Sparring } from './game/sparring.js'
import { Ring } from './game/ring.js'

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')
const $ = id => document.getElementById(id)

function flash(node, text) {
  node.textContent = text
  node.hidden = false
  // Replaying a compositor animation avoids a forced layout on each hit.
  if (!document.body.classList.contains('lite') && !reduceMotion.matches) {
    node.animate([{ scale: '.8', opacity: .55 }, { scale: '1.08', offset: .48 }, { scale: '1', opacity: 1 }],
      { duration: 225, easing: 'ease-out' })
  }
}

const bars = Array.from(document.querySelectorAll('.side'), side => ({
  hp: side.querySelector('.hp'),
  value: side.querySelector('.label span:last-child'),
  damage: side.querySelector('.damage'),
  stamina: side.querySelector('.energy div')
}))

function meter(index, player) {
  const { hp, stamina, damage, value } = bars[index]
  const points = String(player.hp)
  if (value.textContent !== points || !hp.style.transform) {
    value.textContent = points
    damage.style.transform = hp.style.transform = 'scaleX(' + player.hp / 100 + ')'
  }
  if (bars[index].lastEnergy !== player.stamina) {
    bars[index].lastEnergy = player.stamina
    stamina.style.transform = 'scaleX(' + player.stamina / 100 + ')'
    stamina.parentNode.classList.toggle('low', player.stamina < 20)
  }
}

export class Fight {
  constructor(sound, budget, setLite) {
    this.wins = [0, 0]
    this.budget = budget
    this.setLite = setLite
    this.sound = sound
    this.ring = new Ring($('ring'))
    this.frame = this.frame.bind(this)
    this.mirror(false)
  }

  stop() {
    cancelAnimationFrame(this.raf)
    clearTimeout(this.resultTimer)
    clearTimeout(this.announceTimer)
    clearTimeout(this.comboTimer)
    clearTimeout(this.reactionTimer)
    clearTimeout(this.incomingTimer)
    clearTimeout(this.powerTimer)
    this.phase = null
    this.mirroring = null
    this.spar = null
    this.solo = null
    this.remoteRig = null
    this.players = null
    $('arena').hidden = true
    document.body.classList.remove('playing', 'ended', 'mirror', 'training')
  }

  mirror(enabled, training=false) {
    if (this.phase || (this.mirroring === enabled && !!this.spar === training)) return
    this.stop()
    this.mirroring = enabled
    this.budget.reset()
    this.ring.reset()
    document.body.classList.toggle('mirror',enabled)
    if(training) {
      document.body.classList.add('training')
      this.you=0
      this.combo=0
      $('arena').hidden=false
      $('power').hidden=$('counter').hidden=$('incoming').hidden=true
      $('results').hidden=$('announce').hidden=$('streak').hidden=$('reaction').hidden=true
      $('move').textContent=''
      this.spar = new Sparring(packet=>{
        if(packet.type==='punch') this.punch(packet)
        if(packet.type==='impact') this.impact(packet)
        if(packet.type==='end') {
          flash($('announce'),'K.O.!')
          this.sound.play('bell')
          this.announceTimer=setTimeout(()=>{
            $('announce').hidden=true
            this.resetCombo()
            this.ring.reset()
          },1520)
        }
      })
      if(this.localPose) this.spar.move(this.localPose)
    }
    this.raf = requestAnimationFrame(this.frame)
  }

  start({ you, duration }, tips, solo = null) {
    this.stop()
    this.solo = solo
    $('opponentName').textContent = solo ? 'BOT' : 'RIVAL'
    this.you = you
    this.phase = 'countdown'
    this.combo = 0
    this.lastSecond = -1
    this.duration = duration
    this.budget.reset()
    this.ring.reset()
    document.body.classList.add('playing')
    $('arena').hidden = $('announce').hidden = false
    $('power').hidden = $('counter').hidden = $('incoming').hidden = true
    $('results').hidden = $('streak').hidden = $('reaction').hidden = true
    $('tips').textContent = tips
    $('move').textContent = $('announce').textContent = ''
    $('again').disabled = false
    $('again').textContent = 'Rematch'
    this.raf = requestAnimationFrame(this.frame)
  }

  // Feed the camera directly to the local gloves between server samples.
  pose(pose) {
    this.localPose = pose
    this.spar?.move(pose)
    this.solo?.pose(pose)
    this.applyPose()
  }

  receivePose(rig) {
    if (!this.phase || this.phase === 'over') return
    this.remoteRig = rig
    this.applyPose()
  }

  applyPose() {
    if (!this.players) return
    const me = this.players[this.you]
    const other = this.players[1 - this.you]
    // Locally render the latest sensor sample without a network round trip.
    // Shared health, stamina and active blocks still come from the referee.
    const guard = this.localPose && this.localPose.guard < .62 ? 0 : me.guard
    this.ring.state({ ...me, ...this.localPose, guard }, { ...other, rig: this.remoteRig })
  }

  frame(now) {
    const density = this.budget.density
    this.budget.sample(now)
    if (density !== this.budget.density) this.setLite(this.budget.lite)
    this.solo?.frame()
    if (this.spar) {
      const players=this.spar.frame(this.localPose)
      if(players) {
        this.players=players
        this.applyPose()
        this.cues(players[0], 'fight')
      }
      this.ring.draw(now)
    } else if (this.mirroring) this.ring.drawMirror(now, this.localPose?.rig, this.localPose?.guard >= .62)
    else if (this.phase) this.ring.draw(now)
    else this.ring.lobby(now)
    this.raf = requestAnimationFrame(this.frame)
  }

  state({ players, phase, ms }) {
    this.players = players
    if (!players[1 - this.you].camera) this.remoteRig = null
    this.applyPose()
    const me = players[this.you]
    meter(0, me)
    meter(1, players[1 - this.you])
    const secs = Math.ceil(ms / 1000)
    if (phase === 'countdown' && secs !== this.lastSecond) {
      flash($('announce'), String(secs))
      this.sound.play('tick')
    }
    if (phase === 'fight' && this.phase === 'countdown') {
      this.sound.play('bell')
      flash($('announce'), 'Fight!')
      this.announceTimer = setTimeout(() => { $('announce').hidden = true }, 560)
      $('tips').textContent = ''
    }
    if (phase !== 'over' && (secs !== this.lastSecond || phase !== this.phase)) {
      const time = phase === 'countdown' ? this.duration / 1000 : secs
      $('timer').textContent = Math.floor(time / 60) + ':' + String(time % 60).padStart(2, '0')
      $('timer').classList.toggle('urgent', time <= 10)
    }
    this.phase = phase
    this.lastSecond = secs
    this.cues(me, phase)
  }

  cues(me, phase) {
    let action = ''
    if (phase === 'fight') {
      if (me.stamina < 12 && this.localPose?.guard >= .62) action = 'Lower hands to recover'
      else if (me.stamina < 20) action = 'Low stamina'
      else if (me.guard >= .62 && this.localPose?.guard >= .62) action = 'Guard up'
      else if (me.y >= .52) action = 'Duck'
      else if (Math.abs(me.x) >= .56) action = 'Slip'
    }
    const counter = phase === 'fight' && me.counterMs > 0 && me.stamina >= 13
    const cue = $('counter')
    if (counter === cue.hidden) cue.hidden = !counter
    if (counter) cue.style.setProperty('--time', me.counterMs / 1400)
    if (counter) action = ''
    const move = $('move')
    if (move.textContent !== action) {
      move.textContent = action
      move.className = action === 'Guard up' ? 'guard' : me.stamina < 20 ? 'low' : ''
    }
  }

  punch({ by, hand, delay, kind, power = .5, counter }, predicted=false) {
    const mine = by === this.you
    if(!predicted) {
      this.ring.punch(mine, hand, delay, power, kind)
      this.sound.play('swing', (hand==='l'?-.6:.6)*(mine?1:-1), power, kind)
    }
    if (!mine) return
    const card = $('power')
    card.classList.toggle('heavy', power >= .75 || counter)
    const type = {hook:'Hook',uppercut:'Uppercut',body:'Body'}[kind] || (hand === 'l' ? 'Jab' : 'Cross')
    $('strike').textContent = (counter ? 'Counter' : type) + ' · ' + Math.round(power * 100) + '%'
    card.querySelector('i').style.transform = 'scaleX(' + power + ')'
    card.hidden = false
    clearTimeout(this.powerTimer)
    this.powerTimer = setTimeout(() => { card.hidden = true }, 950)
  }

  impact(packet) {
    const { by, hand, result, damage, power, counter, zone, kind } = packet
    const mine = by === this.you
    this.ring.impact(mine, packet)
    if (result==='miss' && !mine) return
    if (!mine && result !== 'dodge' && !reduceMotion.matches) {
      $('shock').classList.toggle('block', result==='block')
      $('shock').animate([{opacity: result==='block' ? .6 : .35 + power*.5},{opacity:0}], {duration:330})
    }
    const heavy = power >= .75
    let sound = result
    if (result === 'hit') {
      sound = zone==='body' ? 'body' : !mine ? 'hurt' : heavy || counter ? 'power' : hand === 'r' ? 'heavy' : 'hit'
    }
    this.sound.play(sound, (hand==='l'?-.28:.28)*(mine?1:-1), power, kind)
    if (!mine && result === 'dodge') this.sound.play('counter')

    // Local damage belongs under your red bar. Both messages can land on
    // the same frame without one player overwriting the other's feedback.
    const hit = $(mine ? 'reaction' : 'incoming')
    hit.style.color = result !== 'hit' ? '#7dfdff' : mine ? (heavy ? '#ffda48' : '#fff9ac') : '#ff735b'
    const prefix = counter ? 'Counter! ' : heavy ? 'Power! ' : ''
    const words = { miss: 'Miss', hit: prefix + (zone==='body'?'Body ':'Head ') + '−' + damage, block: mine ? 'Blocked' : 'Block!', dodge: mine ? 'Miss' : 'Dodge!' }
    flash(hit, words[result])
    const timer = mine ? 'reactionTimer' : 'incomingTimer'
    clearTimeout(this[timer])
    this[timer] = setTimeout(() => { hit.hidden = true }, 580)
    if (mine && result === 'hit') {
      clearTimeout(this.comboTimer)
      if (++this.combo >= 2) {
        flash($('streak'), this.combo + ' HIT!')
        this.sound.play('combo')
      }
      this.comboTimer = setTimeout(() => this.resetCombo(), 1900)
    } else if (mine || result === 'hit') this.resetCombo()
  }

  resetCombo() {
    this.combo = 0
    $('streak').hidden = true
  }

  end({ players, reason, winner }) {
    this.phase = 'over'
    clearTimeout(this.announceTimer)
    this.resetCombo()
    $('power').hidden = $('counter').hidden = true
    $('tips').textContent = ''
    const draw = winner === null
    const won = winner === this.you
    const headline = { ko: 'K.O.!', time: 'Time!', left: 'Rival left' }
    const cause = { ko: 'Knockout', time: 'Time up', left: 'Friend disconnected' }
    flash($('announce'), headline[reason])
    if (reason === 'time') $('timer').textContent = '0:00'
    this.sound.play('bell')
    $('verdict').textContent = draw ? 'Draw' : won ? 'You win!' : 'You lose'
    $('reason').textContent = cause[reason]
    const me = players[this.you], other = players[1 - this.you]
    if (!draw && reason !== 'left') this.wins[won ? 0 : 1]++
    const fields = ['YOU', '', $('opponentName').textContent, me.hp, 'Health', other.hp, me.hits, 'Hits', other.hits,
      me.blocks, 'Blocks', other.blocks, me.dodges, 'Dodges', other.dodges,
      me.counters, 'Counters', other.counters, this.wins[0], 'Wins', this.wins[1]]
    $('stats').replaceChildren(...fields.map(value => {
      const cell = document.createElement('span')
      cell.textContent = value
      return cell
    }))
    this.resultTimer = setTimeout(() => {
      $('announce').hidden = true
      $('results').hidden = false
      document.body.classList.add('ended')
      cancelAnimationFrame(this.raf)
      if (!draw) this.sound.play(won ? 'win' : 'loss')
    }, reason === 'ko' ? 1250 : 850)
  }
}
