import { Ring } from './game/ring.js'

const $ = id => document.getElementById(id)
const background = new Image()
background.src = '/assets/ring.webp'

function flash(node, text) {
  node.textContent = text
  node.hidden = false
  node.classList.remove('pop')
  void node.offsetWidth
  node.classList.add('pop')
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
  stamina.style.transform = 'scaleX(' + player.stamina / 100 + ')'
  stamina.parentNode.classList.toggle('low', player.stamina < 20)
}

export class Fight {
  constructor(sound) {
    this.sound = sound
    this.ring = new Ring($('ring'), background)
    this.frame = this.frame.bind(this)
  }

  stop() {
    cancelAnimationFrame(this.raf)
    clearTimeout(this.resultTimer)
    clearTimeout(this.announceTimer)
    clearTimeout(this.comboTimer)
    clearTimeout(this.reactionTimer)
    this.phase = null
    this.players = null
    $('arena').hidden = true
    document.body.classList.remove('playing', 'ended')
  }

  start({ you, duration }, tips) {
    this.stop()
    this.you = you
    this.phase = 'countdown'
    this.combo = 0
    this.lastSecond = -1
    this.duration = duration
    this.ring.reset()
    document.body.classList.add('playing')
    $('arena').hidden = $('announce').hidden = false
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
    this.applyPose()
  }

  applyPose() {
    if (!this.players) return
    const me = this.players[this.you]
    this.ring.state({ ...me, ...this.localPose, guard: me.guard }, this.players[1 - this.you])
  }

  frame(now) {
    this.ring.draw(now)
    this.raf = requestAnimationFrame(this.frame)
  }

  state({ players, phase, ms }) {
    this.players = players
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
    let action = ''
    if (phase === 'fight') {
      if (me.stamina < 13) action = 'Recover'
      else if (me.y >= .52) action = 'Duck'
      else if (Math.abs(me.x) >= .56) action = 'Slip'
      else if (me.guard >= .62) action = 'Guard'
    }
    if ($('move').textContent !== action) $('move').textContent = action
  }

  punch({ by, hand, delay, aimX, aimY }) {
    this.ring.punch(by === this.you, hand, delay, aimX, aimY)
    this.sound.play('swing')
  }

  impact({ by, hand, result, damage }) {
    const mine = by === this.you
    this.ring.impact(mine, hand, result, damage)
    let sound = result
    if (result === 'hit') sound = mine ? (hand === 'r' ? 'heavy' : 'hit') : 'hurt'
    this.sound.play(sound)
    const hit = $('reaction')
    hit.style.color = result !== 'hit' ? '#7dfdff' : (mine ? '#fff9ac' : '#ff735b')
    const words = { hit: '-' + damage, block: 'Block!', dodge: mine ? 'Miss' : 'Dodge!' }
    flash(hit, words[result])
    clearTimeout(this.reactionTimer)
    this.reactionTimer = setTimeout(() => { hit.hidden = true }, 520)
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
    const fields = ['YOU', '', 'RIVAL', me.hp, 'Health', other.hp, me.hits, 'Hits', other.hits,
      me.blocks, 'Blocks', other.blocks, me.dodges, 'Dodges', other.dodges]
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
