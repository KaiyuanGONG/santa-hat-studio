// The old-browser check that the root layout inlines in <head> (see OLD_BROWSER_SCRIPT).

/**
 * The check's decision, as ES5 source (inlined into the script, and unit-tested by evaluating it): `(F, arr)` is true when
 * this browser can run the app. F is the Function constructor, arr any array. It compiles what the built bundles need:
 * a class static block (Next's router uses one) and `??=`, and asks for Array.prototype.at. Only a SyntaxError means "too
 * old"; any other error from F means "cannot tell", which counts as "can run".
 */
export const CAN_RUN = "function(F,arr){try{new F('class A{static{}};var a;a??=1');}catch(e){return !(e&&e.name==='SyntaxError');}return typeof arr.at==='function';}";

/**
 * Runs in <head> before any framework code, in plain ES5, and never throws. It asks for what the built bundles need and
 * the oldest supported browsers have (Safari 16.4, Chrome 111): class static blocks (Next's own router uses one), `??=`
 * and Array.prototype.at. A browser without them (iOS below 16.4, old in-app browsers) would show a blank page forever;
 * instead the body is replaced by a short bilingual notice with the page's link in a selectable field. The link is
 * origin + path only: never the query, never the fragment (a manage link's #k= is neither shown nor kept: it also leaves
 * the address bar). The framework is kept from starting (its RSC buffer, self.__next_f, cannot be read), so nothing
 * renders over the notice.
 * Only a SyntaxError from the probe means "old": any other error (an EvalError under a Content-Security-Policy without
 * 'unsafe-eval', for one) means it cannot tell, and the app starts as usual. A CSP would otherwise take the site down.
 * Its two strings (old.title, old.body) are written here in both languages: the one allowed exception to the rule that
 * every visible string comes from src/shared/messages (the messages are in the bundles this browser cannot run).
 */
export const OLD_BROWSER_SCRIPT = `(function(){try{
if((${CAN_RUN})(Function,[]))return;
var link=(location.origin||(location.protocol+'//'+location.host))+location.pathname;
try{if(location.hash)history.replaceState(null,'',location.pathname+location.search);}catch(e){}
try{Object.defineProperty(window,'__next_f',{configurable:false,get:function(){throw new Error('unsupported browser');},set:function(){}});}catch(e){}
try{var st=document.createElement('style');st.appendChild(document.createTextNode('body>*{display:none!important}body>#old-browser{display:block!important}'));document.getElementsByTagName('head')[0].appendChild(st);}catch(e){}
var show=function(){try{
if(document.getElementById('old-browser'))return;
var b=document.body;while(b.firstChild)b.removeChild(b.firstChild);
b.style.cssText='margin:0;padding:48px 16px;box-sizing:border-box;min-height:100%;background:#2F9A94;color:#0F2E2C;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif';
var box=document.createElement('div');box.id='old-browser';box.setAttribute('role','alert');
box.style.cssText='box-sizing:border-box;max-width:420px;margin:0 auto;padding:22px 18px;background:#FFF8EA;border-radius:16px;line-height:1.5';
var add=function(tag,text,css,lang){var el=document.createElement(tag);el.appendChild(document.createTextNode(text));el.style.cssText=css;if(lang)el.setAttribute('lang',lang);box.appendChild(el);return el;};
add('h1','这个浏览器太旧了，打不开这一页','margin:0 0 6px;font-size:20px','zh-CN');
add('p','复制下面的链接，换一个新一点的浏览器打开，或者先把手机系统升级一下。','margin:0 0 14px;font-size:15px','zh-CN');
add('h2','This browser is too old to open this page','margin:0 0 6px;font-size:17px','en');
add('p','Copy the link below and open it in a newer browser, or update your phone first.','margin:0 0 14px;font-size:14px','en');
var f=document.createElement('input');f.type='text';f.readOnly=true;f.value=link;f.setAttribute('aria-label','链接 / Link');
f.style.cssText='box-sizing:border-box;width:100%;font-size:16px;padding:10px;border:2px solid #0F2E2C;border-radius:10px;background:#fff;color:#0F2E2C;-webkit-user-select:text;user-select:text';
f.onfocus=function(){try{this.select();this.setSelectionRange(0,this.value.length);}catch(e){}};
box.appendChild(f);b.appendChild(box);
}catch(e){}};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',show,false);else show();
}catch(e){}})();`;
