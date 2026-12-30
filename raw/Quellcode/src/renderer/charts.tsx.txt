import { useEffect, useRef } from 'react'
import * as echarts from 'echarts/core'
import { BarChart, LineChart, PieChart, SankeyChart, HeatmapChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, LegendComponent, CalendarComponent, VisualMapComponent, MarkLineComponent, MarkAreaComponent, MarkPointComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
echarts.use([BarChart, LineChart, PieChart, SankeyChart, HeatmapChart, GridComponent, TooltipComponent, LegendComponent, CalendarComponent, VisualMapComponent, MarkLineComponent, MarkAreaComponent, MarkPointComponent, CanvasRenderer])
export const PALETTE = ['#14213d', '#b99a4a', '#2f6b4f', '#9b2c2c', '#5b6b8a', '#3f7d83', '#7a4e6d', '#8a5a2b', '#7f9a74', '#a8a08a']
export const base = { animation: false, color: PALETTE, textStyle: { fontFamily: "'IBM Plex Sans','Segoe UI',sans-serif", color: '#33405a' }, grid: { left: 58, right: 18, top: 30, bottom: 28 }, tooltip: { trigger: 'axis', backgroundColor: '#fffdf8', borderColor: '#d9d3c3', textStyle: { color: '#14213d', fontSize: 12 } } }
export const axisCommon = { axisLine: { lineStyle: { color: '#c9c2ae' } }, axisLabel: { color: '#6b7488', fontSize: 11 }, splitLine: { lineStyle: { color: '#eee8d8' } } }
export const kFmt = (v: number) => Math.abs(v) >= 1e5 ? (v / 1e5).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + 'k' : (v / 100).toLocaleString('de-DE', { maximumFractionDigits: 0 })
export function Chart({ option, height = 260, onClick }: { option: any; height?: number; onClick?: (p: any) => void }) {
  const el = useRef<HTMLDivElement>(null), chart = useRef<echarts.ECharts | null>(null)
  useEffect(() => {
    const c = echarts.init(el.current!, undefined, { renderer: 'canvas' }); chart.current = c
    const ro = new ResizeObserver(() => c.resize()); ro.observe(el.current!)
    return () => { ro.disconnect(); c.dispose(); chart.current = null }
  }, [])
  useEffect(() => { chart.current?.setOption({ ...base, ...option }, true); chart.current?.off('click'); if (onClick) chart.current?.on('click', onClick) }, [option, onClick])
  return <div ref={el} style={{ width: '100%', height }} />
}
