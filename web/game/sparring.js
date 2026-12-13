import { Bout } from './bout.js'

const neutral = { x:0, y:0, guard:0, lx:.25, ly:.45, rx:.75, ry:.45 }
const responses = ['straight','hook','straight','uppercut']

// A local partner occupies the other corner until a friend joins. Both
// modes run the same referee. Only the source of the second input changes.
export class Sparring {
  constructor(emit) {
    this.emit = emit
    this.reset(performance.now())
  }

  reset(now) {
    this.bout = new Bout(now, this.emit, {countdown:0, duration:Infinity})
    this.again = Infinity
    this.reply = Infinity
    this.last = -Infinity
    this.turn = 0
    this.cover = 0
    this.active = 0
  }

  move(pose, now=performance.now()) {
    this.bout.tick(now)
    this.bout.pose(0,pose,now,!!pose.rig)
  }

  punch(hand,power,kind) {
    const now=performance.now()
    this.bout.tick(now)
    this.bout.punch(0,hand,now,power,kind)
    if (this.bout.over) return
    this.active=now+6400
    this.reply=Math.min(this.reply,now+1920)
  }

  frame(pose) {
    const now=performance.now()
    if(now>=this.again) this.reset(now)
    const b=this.bout
    b.tick(now)
    if (b.over) {
      if (this.again!==Infinity) return
      this.again=now+1610
      return b.snapshot(now).players
    }
    if(now-this.last<28) return
    this.last=now
    if(pose && !pose.rig) b.pose(0,pose,now)
    const next=this.reply-now
    const ready=now<this.active
    // Move the target, load up on one side and occasionally show a high
    // cover after a cross. Give the player room to find their rhythm.
    const side=this.turn%2?1:-1
    const load=ready && next<460 ? Math.sin(Math.PI*next/460) : 0
    const x=.24*Math.sin(now*.0029)+.085*Math.sin(now*.007)+side*.33*load
    const y=.067+.062*Math.sin(now*.006)+.19*load
    b.pose(1,{ ...neutral,x,y,guard:Number(ready && now<this.cover && this.cover-now<780) },now)
    if (next<=0) {
      if(ready){
        b.punch(1,side<0?'l':'r',now,.29+.13*(this.turn%3),responses[this.turn%4])
        if(++this.turn%2===0) this.cover=now+1570
        this.reply=now+2350
      } else this.reply=Infinity
    }
    return b.snapshot(now).players
  }
}
