// Each pose fits in 46 bytes. Positions are measured to a thousandth
// of a shoulder width so both players can render subpixel movement.
const axes = ['x', 'y', 'guard', 'lx', 'ly', 'rx', 'ry']
const joints = 16
const bytes = (axes.length + joints) * 2

export function packPose(pose) {
  const view = new DataView(new ArrayBuffer(bytes))
  for (let i = 0; i < axes.length + joints; i++) {
    const value = i < axes.length ? pose[axes[i]] : pose.rig[i - axes.length]
    const min = i === 0 ? -1 : i < axes.length ? 0 : -4
    const max = i < axes.length ? 1 : 4
    view.setInt16(i * 2, Math.round(1000 * Math.max(min, Math.min(max, value))), true)
  }
  return view.buffer
}

export function unpackPose(buffer) {
  if (buffer.byteLength !== bytes) return null
  const view = ArrayBuffer.isView(buffer)
    ? new DataView(buffer.buffer, buffer.byteOffset, bytes)
    : new DataView(buffer)
  const pose = { rig: new Array(joints) }
  for (let i = 0; i < axes.length + joints; i++) {
    const value = view.getInt16(i * 2, true) / 1000
    if (i < axes.length) {
      if (value < (i ? 0 : -1) || value > 1) return null
      pose[axes[i]] = value
    } else {
      const j = i - axes.length
      if (Math.abs(value) > 4 || ((j === 8 || j === 13) && (value < 0 || value > 1))) return null
      pose.rig[j] = value
    }
  }
  return pose
}
