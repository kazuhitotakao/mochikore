<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * D-82：公開リスト（公開内容）に付けたタグ。1リスト5個まで、選んだ順に出す。
 * 公開リストを削除すると一緒に消え、運営がタグを消すと付いていた公開リストから外れる。
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('public_list_tags', function (Blueprint $table) {
            $table->id();
            $table->foreignId('public_list_id')->constrained()->cascadeOnDelete();
            // 人気タグ・候補はタグごとに数えるので、外部キーの索引も使う
            $table->foreignId('tag_id')->constrained()->cascadeOnDelete();
            $table->unsignedTinyInteger('sort_order');
            $table->unique(['public_list_id', 'tag_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('public_list_tags');
    }
};
