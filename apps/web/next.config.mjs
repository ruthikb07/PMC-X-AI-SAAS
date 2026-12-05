const api=process.env.API_INTERNAL_ORIGIN??'http://127.0.0.1:4210';
export default {devIndicators:false,poweredByHeader:false,async rewrites(){return [{source:'/v1/:path*',destination:api+'/v1/:path*'},{source:'/api/auth/:path*',destination:api+'/api/auth/:path*'}]}};
