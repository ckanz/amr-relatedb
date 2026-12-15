import type { GraphNode } from '../../types/amr'
import {
  aroUrl,
  formatPropertyLabel,
  getGeneModels,
  MISSING_VALUE,
} from '../inspectorHelpers'

const MODEL_PROPERTY_KEYS = new Set(['modelIds', 'modelNames', 'modelTypes'])

function renderPropertyValue(key: string, value: unknown) {
  if (value === null || value === undefined || value === '') {
    return MISSING_VALUE
  }

  if (key === 'aroAccession' && typeof value === 'string') {
    const url = aroUrl(value)
    if (url !== null) {
      return (
        <a href={url} target="_blank" rel="noopener noreferrer">
          {value}
          <span className="inspector-visually-hidden"> (opens in new tab)</span>
        </a>
      )
    }
  }

  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No'
  }

  if (Array.isArray(value)) {
    return value.length === 0 ? MISSING_VALUE : value.map((item) => String(item)).join(', ')
  }

  if (typeof value === 'object') {
    return JSON.stringify(value)
  }

  return String(value)
}

export function PropertiesTable({ node }: { node: GraphNode }) {
  const isGene = node.label === 'ResistanceGene'
  const propertyEntries = Object.entries(node.properties).filter(
    ([key]) => key !== 'description' && !(isGene && MODEL_PROPERTY_KEYS.has(key)),
  )
  const models = isGene ? getGeneModels(node.properties) : []

  return (
    <table className="inspector-properties">
      <tbody>
        {propertyEntries.map(([key, value]) => (
          <tr key={key}>
            <th scope="row">{formatPropertyLabel(key)}</th>
            <td>{renderPropertyValue(key, value)}</td>
          </tr>
        ))}
        {isGene && (
          <tr>
            <th scope="row">Models</th>
            <td>
              {models.length === 0 ? (
                MISSING_VALUE
              ) : (
                <table className="inspector-models">
                  <thead>
                    <tr>
                      <th scope="col">ID</th>
                      <th scope="col">Name</th>
                      <th scope="col">Type</th>
                    </tr>
                  </thead>
                  <tbody>
                    {models.map((model, index) => (
                      <tr key={`${model.modelId}-${index}`}>
                        <td>{model.modelId === '' ? MISSING_VALUE : model.modelId}</td>
                        <td>{model.modelName === '' ? MISSING_VALUE : model.modelName}</td>
                        <td>{model.modelType ?? MISSING_VALUE}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  )
}
