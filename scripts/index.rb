require 'json'
require 'bcdice'

# Ask original Ruby for identities and ancestry in a separate process. The
# parent remains clean, so a child can't rely on the bulk registry preload.
listed=IO.popen('-', 'r') do |io|
  if io
    JSON.parse(io.read)
  else
    rows=BCDice.all_game_systems.to_h do |k|
      lineage=k.ancestors.drop(1).filter_map do |a|
        next unless a.is_a?(Class)
        a.name&.match(/\ABCDice::GameSystem::([A-Z]\w*)\z/)&.[](1)
      end.reverse
      [k::ID, [k.name.split('::').last,lineage]]
    end
    puts JSON.generate(rows)
    exit
  end
end

requirements={}
def can_load(id, prerequisites)
  pid=fork do
    begin
      prerequisites.each{|feature|require("bcdice/game_system/#{feature}")}
      exit! (BCDice.dynamic_load(id)&.const_get(:ID)==id ? 0 : 1)
    rescue StandardError,LoadError
      exit! 1
    end
  end
  Process.wait2(pid).last.success?
end
listed.each do |id,(klass,ancestors)|
  next if can_load(id,[])
  raise "upstream dynamic load cannot resolve #{id} with its known ancestry" unless ancestors.any? && can_load(id,ancestors)
  requirements[id]=ancestors
end
puts JSON.generate({version:BCDice::VERSION,games:listed.transform_values(&:first),implicit:requirements})
