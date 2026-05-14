import Store from 'electron-store'
import { DeviceConnection } from './types'

interface ConnectionStore {
  connections: DeviceConnection[]
}

export class ConnectionManager {
  private store: Store<ConnectionStore>

  constructor() {
    this.store = new Store<ConnectionStore>({
      name: 'connections',
      defaults: {
        connections: [],
      },
    })
  }

  save(connection: DeviceConnection): void {
    const connections = this.store.get('connections')
    const index = connections.findIndex(c => c.id === connection.id)

    if (index !== -1) {
      connections[index] = connection
    } else {
      connections.push(connection)
    }

    this.store.set('connections', connections)
  }

  remove(id: string): void {
    const connections = this.store.get('connections')
    const filtered = connections.filter(c => c.id !== id)
    this.store.set('connections', filtered)
  }

  get(id: string): DeviceConnection | undefined {
    const connections = this.store.get('connections')
    return connections.find(c => c.id === id)
  }

  getConnections(): DeviceConnection[] {
    return this.store.get('connections')
  }

  getRecent(limit: number = 10): DeviceConnection[] {
    const connections = this.store.get('connections')
    return connections
      .sort((a, b) => {
        const aTime = a.lastConnected?.getTime() || 0
        const bTime = b.lastConnected?.getTime() || 0
        return bTime - aTime
      })
      .slice(0, limit)
  }

  getFavorites(): DeviceConnection[] {
    const connections = this.store.get('connections')
    return connections.filter(c => c.isFavorite)
  }

  updateLastConnected(id: string): void {
    const connections = this.store.get('connections')
    const connection = connections.find(c => c.id === id)
    if (connection) {
      connection.lastConnected = new Date()
      this.store.set('connections', connections)
    }
  }

  toggleFavorite(id: string): void {
    const connections = this.store.get('connections')
    const connection = connections.find(c => c.id === id)
    if (connection) {
      connection.isFavorite = !connection.isFavorite
      this.store.set('connections', connections)
    }
  }
}
