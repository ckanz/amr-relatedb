import wasmUrl from '@relate/relate-wasm/relate_bg.wasm?url'
import './App.css'

function App() {
  return (
    <main>
      <link rel="preload" href={wasmUrl} as="fetch" type="application/wasm" crossOrigin="anonymous" />
      <p className="eyebrow">CARD knowledge graph</p>
      <h1>AMR Graph Explorer</h1>
      <p>Explore antimicrobial resistance pathogens, genes, drug classes, and mechanisms.</p>
    </main>
  )
}

export default App
