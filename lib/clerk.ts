import { auth, currentUser } from '@clerk/nextjs/server'

export async function getAuth() {
  return await auth()
}

export async function getCurrentUser() {
  return await currentUser()
}

export async function getUserId(): Promise<string | null> {
  const { userId } = await auth()
  return userId
}

export async function requireAuth() {
  const { userId } = await auth()
  if (!userId) {
    throw new Error('Unauthorized')
  }
  return userId
}
