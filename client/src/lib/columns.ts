/** Named so queries never ask for the old billing columns that phase 5 drops. */
export const CLIENT_COLUMNS = 'id, user_id, name, email, address, created_at'
export const PROJECT_COLUMNS = 'id, user_id, client_id, name, archived, created_at'
export const PROJECT_WITH_CLIENT = `${PROJECT_COLUMNS}, clients(id, name)`
