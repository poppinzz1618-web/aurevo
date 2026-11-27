import { httpsCallable } from 'firebase/functions';
import { getFirebaseServices } from './app';
export interface RestaurantRegistrationRequest { id:string; applicantUid:string; email:string; restaurantName:string; ownerName:string; phone:string; address:string; description?:string; gstin?:string; legalBusinessName?:string; gstAddress?:string; logoUrl?:string; status:'pending_review'|'approved'|'rejected'; restaurantId?:string; restaurantSlug?:string; createdAt?:unknown; }
function service(){const s=getFirebaseServices();if(!s)throw new Error('Firebase is not configured.');return s.functions;}
export async function listRegistrationRequests(){const r=await httpsCallable<void,{requests:RestaurantRegistrationRequest[]}>(service(),'listRestaurantRegistrationRequests')();return r.data.requests;}
export async function decideRegistration(requestId:string,decision:'approve'|'reject',reason=''){await httpsCallable<{requestId:string;decision:'approve'|'reject';reason:string},unknown>(service(),'decideRestaurantRegistration')({requestId,decision,reason});}
