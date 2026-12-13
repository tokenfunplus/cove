//go:build darwin && cgo

#import <Foundation/Foundation.h>
#import <NaturalLanguage/NaturalLanguage.h>
#import <math.h>

// Cache only App-authored examples and Cove's fixed examples. User text is
// embedded once for this call and never retained in the cache.
static NSData *unitVector(NLEmbedding *embedding, NSString *text) {
    NSUInteger size = embedding.dimension;
    NSMutableData *data = [NSMutableData dataWithLength:size * sizeof(float)];
    float *values = data.mutableBytes;
    if (![embedding getVector:values forString:text]) return nil;
    double squares = 0;
    for (NSUInteger i = 0; i < size; i++) squares += values[i] * values[i];
    if (!(squares > 0)) return nil;
    double norm = sqrt(squares);
    for (NSUInteger i = 0; i < size; i++) values[i] /= norm;
    return data;
}

static double nearest(NLEmbedding *embedding, NSString *language, NSData *query, NSArray<NSString *> *examples) {
    static NSCache *cache;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        cache = [NSCache new];
        cache.countLimit = 256;
    });
    double best = 2;
    const float *q = query.bytes;
    for (NSString *example in examples) {
        NSArray *key = @[language, @(embedding.revision), example];
        NSData *vector = [cache objectForKey:key];
        if (!vector) {
            vector = unitVector(embedding, example);
            if (!vector) continue;
            [cache setObject:vector forKey:key];
        }
        const float *v = vector.bytes;
        double dot = 0;
        for (NSUInteger i = 0; i < embedding.dimension; i++) dot += q[i] * v[i];
        // Euclidean distance between unit vectors, in [0, 2].
        best = fmin(best, sqrt(fmax(0, 2 - 2 * dot)));
    }
    return best;
}

void coveAppMatches(const char *raw, const char *rawPanels, double *distances, int count) {
    @autoreleasepool {
        NSString *text = [NSString stringWithUTF8String:raw];
        NLLanguage language = [NLLanguageRecognizer dominantLanguageForString:text];
        BOOL chinese = [language isEqual:NLLanguageSimplifiedChinese];
        if (!chinese && ![language isEqual:NLLanguageEnglish]) return;
        NLEmbedding *embedding = [NLEmbedding sentenceEmbeddingForLanguage:language];
        if (!embedding) return;
        NSData *query = unitVector(embedding, text);
        if (!query) return;
        NSArray *ordinary = chinese ? @[@"\u4e66\u5c55\u51e0\u70b9\u5f00\u95e8", @"\u9879\u76ee\u4ec0\u4e48\u65f6\u5019\u4e0a\u7ebf", @"\u7528\u4e00\u53e5\u8bdd\u603b\u7ed3\u8fd9\u4efd\u6750\u6599", @"\u5217\u51fa\u63a5\u4e0b\u6765\u7684\u5f85\u529e", @"\u628a\u8fd9\u6bb5\u8bdd\u7ffb\u8bd1\u6210\u82f1\u6587", @"\u76f4\u63a5\u5728\u804a\u5929\u91cc\u56de\u7b54", @"\u8c01\u8d1f\u8d23\u8fd9\u4e2a\u6a21\u5757"]
            : @[@"When is the event and what time does it start?", @"What is the launch date?", @"Give me a brief summary.", @"List my next tasks.", @"Translate this text.", @"Just answer in this chat.", @"Who owns this component?"];
        // Broad or out-of-domain requests can stay in ordinary chat. Distances
        // are geometric model outputs, not calibrated intent probabilities.
        double best = fmin(chinese ? 0.34 : 0.94, nearest(embedding, language, query, ordinary) - 0.035);
        NSData *json = [NSData dataWithBytes:rawPanels length:strlen(rawPanels)];
        id groups = [NSJSONSerialization JSONObjectWithData:json options:0 error:NULL];
        if ([groups isKindOfClass:NSArray.class]) {
            int index = 0;
            for (NSArray *examples in groups) {
                if (index >= count) break;
                double distance = nearest(embedding, language, query, examples);
                distances[index++] = distance < best ? distance : -1;
            }
        }
    }
}
