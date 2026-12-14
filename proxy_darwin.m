//go:build darwin && cgo

#import <Foundation/Foundation.h>
#import <CFNetwork/CFNetwork.h>

// NULL leaves environment settings in effect. An empty string means the
// configured proxy explicitly bypasses this destination.
char *omniProxy(const char *target) {
    @autoreleasepool {
        NSURL *url = [NSURL URLWithString:[NSString stringWithUTF8String:target]];
        NSDictionary *settings = [(NSDictionary *)CFNetworkCopySystemProxySettings() autorelease];
        if (!url || !settings) return NULL;
        NSString *key = [url.scheme isEqualToString:@"https"] ? @"HTTPSEnable" : @"HTTPEnable";
        if (![settings[key] boolValue] && ![settings[@"SOCKSEnable"] boolValue]) return NULL;

        NSArray *routes = [(NSArray *)CFNetworkCopyProxiesForURL((CFURLRef)url, (CFDictionaryRef)settings) autorelease];
        NSDictionary *route = routes.firstObject;
        NSString *type = route[(NSString *)kCFProxyTypeKey];
        if ([type isEqual:(NSString *)kCFProxyTypeNone]) return strdup("");
        NSURLComponents *proxy = [[[NSURLComponents alloc] init] autorelease];
        if ([type isEqual:(NSString *)kCFProxyTypeSOCKS]) {
            proxy.scheme = @"socks5";
        } else if ([type isEqual:(NSString *)kCFProxyTypeHTTP] || [type isEqual:(NSString *)kCFProxyTypeHTTPS]) {
            // HTTPS destinations use CONNECT through a plain HTTP proxy.
            proxy.scheme = @"http";
        } else {
            return NULL;
        }
        proxy.host = route[(NSString *)kCFProxyHostNameKey];
        proxy.port = route[(NSString *)kCFProxyPortNumberKey];
        if (!proxy.host.length || !proxy.port || !proxy.string) return NULL;
        return strdup(proxy.string.UTF8String);
    }
}
