// Page coordinates use a top-left origin. Layout and cell boxes are normalized
// against the image submitted to this step, before network resizing or padding.
static void orient(Ort::Env &env, const std::string &root, const Image &image) {
  constexpr int side = 224;
  double ratio = std::min(image.width,image.height)/256.;
  std::vector<float> input(3*side*side);
  for (int y=0; y<side; ++y) for (int x=0; x<side; ++x) for(int c=0;c<3;++c) {
    double u=(x+.5-side/2)*ratio+(image.width-1)*.5, v=(y+.5-side/2)*ratio+(image.height-1)*.5;
    float value = sample(image.pixels.data()+c,image.width,image.height,4,u,v);
    float a = sample(image.pixels.data()+3,image.width,image.height,4,u,v);
    input[(c*side+y)*side+x] = ((value+255-a)/255-mean[c])/deviation[c];
  }
  Network net(env,root+"/inference.onnx");
  auto result=net.run(input,side,side);
  auto scores=floats(result,4);
  uint8_t turns=std::max_element(scores,scores+4)-scores;
  Image rotated(turns%2?image.height:image.width,turns%2?image.width:image.height);
  for(int y=0;y<image.height;++y) for(int x=0;x<image.width;++x) {
    int u=x,v=y;
    if(turns==1){u=y;v=image.width-x-1;}
    if(turns==2){u=image.width-x-1;v=image.height-y-1;}
    if(turns==3){u=image.height-y-1;v=x;}
    std::copy_n(&image.pixels[(y*image.width+x)*4],4,&rotated.pixels[(v*rotated.width+u)*4]);
  }
  require(std::fwrite(&turns,1,1,stdout)==1);
  writePNG(rotated);
}

static void unwarp(Ort::Env &env, const std::string &root, Image &image) {
  int w=image.width,h=image.height;
  auto input=rgbTensor(image,w,h,1,0);
  std::swap_ranges(input.begin(),input.begin()+w*h,input.begin()+2*w*h);
  Network net(env,root+"/inference.onnx");
  auto output=net.run(input,w,h);
  auto data=floats(output,3*w*h);
  for(int i=0;i<w*h;++i){
    for(int c=0;c<3;++c) image.pixels[4*i+c]=uint8_t(std::clamp(data[(2-c)*w*h+i],0.f,1.f)*255+.5f);
    image.pixels[4*i+3]=255;
  }
  writePNG(image);
}

static NSArray *bounds(double x0,double y0,double x1,double y1) {
  return @[@(std::clamp(x0,0.,1.)),@(std::clamp(y0,0.,1.)),@(std::clamp(x1,0.,1.)),@(std::clamp(y1,0.,1.))];
}

static void detectLayout(Ort::Env &env, const std::string &root, const Image &image, NSMutableArray *regions) {
  NSArray *labels = @[@"abstract",@"algorithm",@"aside_text",@"chart",@"content",@"display_formula",
    @"doc_title",@"figure_title",@"footer",@"footer_image",@"footnote",@"formula_number",@"header",
    @"header_image",@"image",@"inline_formula",@"number",@"paragraph_title",@"reference",@"reference_content",
    @"seal",@"table",@"text",@"vertical_text",@"vision_footnote"];
  auto pixels=rgbTensor(image,800,800,1,0);
  std::vector<float> shape{800,800},scale{800.f/image.height,800.f/image.width};
  ToolValues args;
  args.push_back(tensorView(shape,{1,2}));
  args.push_back(tensorView(pixels,{1,3,800,800}));
  args.push_back(tensorView(scale,{1,2}));
  auto out=runGraph(env,root+"/inference.onnx",args,1);
  auto dims=out[0].GetTensorTypeAndShapeInfo().GetShape();
  require(dims.size()==2 && dims[1]==7 && dims[0]<=1000);
  if(!dims[0]) return;
  auto boxes=floats(out[0],dims[0]*7);
  std::vector<const float *> ordered;
  for(int i=0;i<dims[0];++i) if(boxes[i*7+1]>=.5) ordered.push_back(boxes+i*7);
  std::stable_sort(ordered.begin(),ordered.end(),[](auto a,auto b){return a[6]<b[6];});
  for(auto p:ordered){
    if(p[0]<0 || p[0]>=labels.count || p[4]<=p[2] || p[5]<=p[3]) continue;
    auto box=bounds(p[2]/image.width,p[3]/image.height,p[4]/image.width,p[5]/image.height);
    [regions addObject:[@{@"label":labels[int(p[0])],@"score":@(p[1]),@"box":box} mutableCopy]];
  }
}

static void detectCells(Ort::Env &env, const std::string &root, const Image &image, NSMutableArray *cells) {
  int side=488, longest=std::max(image.width,image.height);
  int w=std::max(1,image.width*side/longest), h=std::max(1,image.height*side/longest);
  auto scaled=imageTensor(image,w,h,true);
  std::vector<float> pixels(3*side*side,0);
  for(int c=0;c<3;++c) for(int y=0;y<h;++y)
    std::copy_n(&scaled[(c*h+y)*w],w,&pixels[(c*side+y)*side]);
  ToolValues args;
  args.push_back(tensorView(pixels,{1,3,side,side}));
  auto out=runGraph(env,root+"/inference.onnx",args,2);
  auto dims=out[1].GetTensorTypeAndShapeInfo().GetShape();
  require(dims.size()==3 && dims[0]==1 && dims[1]>0 && dims[1]<=512 && dims[2]==50);
  auto polygons=floats(out[0],dims[1]*8);
  auto scores=floats(out[1],dims[1]*50);
  std::vector<int> tokens;
  for(int i=0;i<dims[1];++i){
    auto p=scores+i*50;
    int t=int(std::max_element(p,p+50)-p);
    if(t==49)break;
    tokens.push_back(t);
  }
  // Pinned SLANet Plus vocabulary after merging the empty-cell token.
  // Track occupancy across row spans instead of trusting generated markup.
  int row=-1,col=0;
  std::array<int,512> occupied{};
  for(size_t i=0;i<tokens.size();++i){
    int t=tokens[i];
    if(t==5){++row;col=0;continue;}
    if(row<0 || (t!=7 && t!=48))continue;
    int rs=1,cs=1;
    if(t==7) for(size_t j=i+1;j<tokens.size() && tokens[j]>=10 && tokens[j]<=47;++j){
      if(tokens[j]<29)cs=tokens[j]-8;
      else rs=tokens[j]-27;
    }
    while(col+cs<=512 && *std::max_element(occupied.begin()+col,occupied.begin()+col+cs)>row) ++col;
    require(col+cs<=512);
    std::fill_n(occupied.begin()+col,cs,row+rs);
    auto p=polygons+8*i;
    double x0=1,y0=1,x1=0,y1=0;
    for(int k=0;k<8;k+=2){
      double x=p[k]*longest/image.width, y=p[k+1]*longest/image.height;
      x0=std::min(x0,x);y0=std::min(y0,y);x1=std::max(x1,x);y1=std::max(y1,y);
    }
    [cells addObject:[@{@"row":@(row),@"column":@(col),@"rowSpan":@(rs),@"columnSpan":@(cs),
      @"box":bounds(x0,y0,x1,y1),@"text":@""} mutableCopy]];
    col+=cs;
  }
}

static void assignLines(const Image &image, Ort::Env &env, NSDictionary *options, NSMutableArray *regions){
  std::string root=[options[@"ocr"] fileSystemRepresentation];
  NSData *data=[NSData dataWithContentsOfFile:options[@"dictionary"]];
  require(data!=nil);
  NSArray *dictionary=[NSJSONSerialization JSONObjectWithData:data options:0 error:nullptr];
  require(dictionary.count>1);
  Network detector(env,root+"/detector.onnx"), recognizer(env,root+"/recognizer.onnx");
  NSMutableArray *lines=[NSMutableArray array];
  readText(detector,recognizer,dictionary,image,lines);
  for(NSDictionary *line in lines){
    NSArray<NSNumber *> *a=line[@"box"];
    double best=0;
    NSMutableDictionary *target=nil;
    for(NSMutableDictionary *item in regions){
      NSArray<NSNumber *> *b=item[@"box"];
      double w=std::min(a[2].doubleValue,b[2].doubleValue)-std::max(a[0].doubleValue,b[0].doubleValue);
      double h=std::min(a[3].doubleValue,b[3].doubleValue)-std::max(a[1].doubleValue,b[1].doubleValue);
      if(w>0 && h>0 && w*h>best){target=item;best=w*h;}
    }
    if(target){
      NSString *text=target[@"text"];
      target[@"text"]=text.length?[NSString stringWithFormat:@"%@ %@",text,line[@"text"]]:line[@"text"];
    }
  }
}

static void documentRegions(Ort::Env &env, const std::string &root, const Image &image, bool table, NSDictionary *options) {
  NSMutableArray *items=[NSMutableArray array];
  if(table) detectCells(env,root,image,items);
  else detectLayout(env,root,image,items);
  if(options[@"ocr"] && items.count) assignLines(image,env,options,items);
  writeJSON(@{(table?@"cells":@"regions"):items,@"width":@(image.width),@"height":@(image.height)});
}
