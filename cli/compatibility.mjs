import { readFileSync, readdirSync } from 'node:fs'

// A declaration inventory, not a promise of every Apple overload or behavior.
export function compatibility() {
  const dir = new URL('../SwiftUI/', import.meta.url)
  const source = readdirSync(dir).filter(f => f.endsWith('.swift')).map(f => readFileSync(new URL(f, dir), 'utf8')).join('\n')
    .replace(/@_cdecl\([^)]*\)\s*public func \w+/g, '')
  const host = readFileSync(new URL('../web/host.js', import.meta.url), 'utf8')
  const drawings = host.slice(host.indexOf('const symbols ='), host.indexOf('const assets ='))
  const names = pattern => [...new Set([...source.matchAll(pattern)].map(m => m[1]).filter(n => !n.startsWith('_')))].sort()
  return {
    schema: 1, runtime: 'swift-wasm',
    types: names(/\bpublic (?:final )?(?:class|enum|struct|protocol|typealias|macro) (\w+)/g),
    functions: names(/\bpublic (?:static )?(?:mutating )?func `?(\w+)/g),
    symbols: [...drawings.matchAll(/'?([\w.]+)'?:\s*'M/g)].map(m => m[1]).sort(),
    symbolVariants: ['.fill', '.circle', '.square', '.circle.fill', '.square.fill'],
    actions: ['inspect','tap','hold','drag','fill','scroll','pinch','rotate','theme','type-size','device','freeze','advance','resume','snapshot','restore','screenshot','replay'],
    limitations: ['Partial SwiftUI overloads and rendering', 'Browser CORS applies', 'No Apple SDK binaries or native signing'],
  }
}

// Classify only recognized names. An unknown symbol could be a user typo.
export function diagnostics(error) {
  const results = []
  for (const [, file, line, column, severity, message] of error.matchAll(/^(.+?):(\d+):(\d+): (error|warning|note): (.*)$/gm)) {
    const unsupported = /(?:no such module|module dependency:?) '(?:UIKit|AppKit|SwiftData|CoreData|MapKit|Combine|AVFoundation|CoreLocation|PhotosUI|StoreKit|Metal|SpriteKit|SceneKit|Charts|WebKit|FoundationNetworking)'/.test(message)
      || /cannot find (?:type )?'(?:NavigationSplitView|ScrollViewReader|Table|DisclosureGroup|ContentUnavailableView|ShareLink|PhotosPicker|UIViewRepresentable|UIViewControllerRepresentable|Map|Chart|VideoPlayer)'/.test(message)
      || /no member '(?:sensoryFeedback|scrollPosition|navigationTransition|swipeActions|containerRelativeFrame|symbolEffect|safeAreaInset)'/.test(message)
    results.push({ file, line: +line, column: +column, severity, kind: unsupported ? 'unsupported' : 'swift', message })
  }
  return results.length ? results : [{ severity: 'error', kind: 'tool', message: error }]
}
