<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        // D-236：「自分だけ」のグループと中の項目だけを変えたときに進める、本人だけの版。
        // packing_lists.grouping_revision（みんなの版）は進めず、ほかのメンバーの SC-09・SC-08 を止めない（D-59）。
        // API はこの2つを足した値を grouping_revision として返し、本人の別の端末では今までどおり変化に気づける
        Schema::create('packing_list_private_revisions', function (Blueprint $table) {
            $table->foreignId('packing_list_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->unsignedBigInteger('revision')->default(0);
            $table->primary(['packing_list_id', 'user_id']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('packing_list_private_revisions');
    }
};
