import { getAuth } from '@/lib/auth';
import { serveMcp } from '@/mcp/endpoint';

const handler = (request: Request) => serveMcp(request, getAuth());
export { handler as GET, handler as POST, handler as DELETE };
