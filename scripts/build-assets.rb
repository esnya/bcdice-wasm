require 'fileutils'
require 'json'
require 'open3'
require 'rbconfig'

source, dest = ARGV
gems = {'concurrent-ruby'=>'LICENSE.txt', 'i18n'=>'MIT-LICENSE', 'racc'=>'COPYING'}
trees = gems.to_h { |name,_| [name, Gem.loaded_specs.fetch(name).full_gem_path] }
racc = trees.fetch('racc')
ruby = RbConfig.ruby

# Use the same generator and no-line-convert flag as the upstream release rule.
rakefile = File.read(File.join(source,'Rakefile'))
targets = rakefile[/^RACC_TARGETS = \[(.*?)^\]\.freeze/m, 1]&.scan(/"([^"]+\.rb)"/)&.flatten
raise 'Review upstream parser generation rule' unless targets && !targets.empty? && rakefile.include?('opts << "--no-line-convert" unless ENV["RACC_DEBUG"]')
targets.each do |target|
  system(ruby,'-I',File.join(racc,'lib'),File.join(racc,'bin','racc'),
         target.sub(/\.rb$/,'.y'),'-o',target,'--no-line-convert',chdir:source, exception:true)
end

paths = [source,*trees.values].map { |p| File.join(p,'lib') }
paths << File.join(trees.fetch('concurrent-ruby'),'lib','concurrent-ruby')
json,status = Bundler.with_unbundled_env do
  Open3.capture2({'RUBYLIB'=>(paths + RbConfig::CONFIG.values_at('rubylibdir','archdir')).join(File::PATH_SEPARATOR)},
                 ruby,File.join(__dir__,'index.rb'))
end
raise 'BCDice registry extraction failed' unless status.success?
authority = JSON.parse(json)
prefix='app/lib/bcdice/game_system/'
skip='app/lib/bcdice/game_system.rb'
core={}
lazy={}
[source,*trees.values].each do |tree|
  Dir.glob('{lib,i18n}/**/*.{rb,yml,yaml,json}',base:tree).sort.each do |path|
    next unless File.file?(File.join(tree,path))
    key='app/'+path
    next if key==skip
    raise "Duplicate source #{key}" if core.key?(key) || lazy.key?(key)
    bytes=File.binread(File.join(tree,path))
    if key.start_with?(prefix) && key!=prefix+'DiceBot.rb'
      raise "Unexpected non-Ruby game feature #{key}" unless key.end_with?('.rb')
      lazy[key]=bytes
    else
      core[key]=bytes.dup.force_encoding(Encoding::UTF_8)
      raise "Non UTF-8 source #{key}" unless core[key].valid_encoding?
    end
  end
end
games=authority.fetch('games').sort.to_h.transform_values { |name| prefix+name+'.rb' }
raise 'Registry feature missing from build files' unless games.values.all? { |key| lazy.key?(key) || core.key?(key) }
FileUtils.mkdir_p(dest)
lazy.each do |key,bytes|
  p=File.join(dest,key)
  FileUtils.mkdir_p(File.dirname(p))
  File.binwrite(p,bytes)
end
File.binwrite(File.join(dest,'core.json'),JSON.generate(core))
File.binwrite(File.join(dest,'index.json'),JSON.generate({
  version:authority.fetch('version'),games:games,
  features:lazy.keys.sort.to_h { |key| [key,true] },implicit:authority.fetch('implicit').sort.to_h,
}))
# Confirm the written representation preserves each Ruby input after JSON UTF-8 decoding.
out=JSON.parse(File.binread(File.join(dest,'core.json')))
raise 'Core source bytes changed' unless core.all? { |key,value| out.fetch(key).b==value.b }
raise 'Lazy source bytes changed' unless lazy.all? { |key,value| File.binread(File.join(dest,key))==value }
notice=File.join(dest,'THIRD_PARTY')
FileUtils.mkdir_p(notice)
FileUtils.cp(File.join(source,'LICENSE'),File.join(notice,'bcdice-LICENSE.txt'))
gems.each do |name,license|
  FileUtils.cp(File.join(trees.fetch(name),license),File.join(notice,"#{name}-LICENSE.txt"))
end
puts "#{authority.fetch('version')}: #{core.length+lazy.length} byte-matched sources, #{games.length} systems"
